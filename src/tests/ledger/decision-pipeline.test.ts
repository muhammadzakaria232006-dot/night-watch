import { describe, expect, it } from 'vitest';
import { runDecisionPipeline } from '../../engine/decision-engine.js';
import { eventToHistoricalRecord } from '../../features/feature-calculator.js';
import type { LedgerBackend } from '../../ledger/ledger-backend.js';
import { compileRuleset } from '../../rules/rule-compiler.js';
import type { EventType, NightWatchEvent, RawRulesetInput, TransferEvent } from '../../types/events.js';
import type { HistoricalEventRecord } from '../../types/features.js';
import type { AccountState, HoldRecord } from '../../types/ledger.js';
import { parseDhakaTimestampMs } from '../../utils/date-time.js';
import { ApiError } from '../../utils/errors.js';

class InMemoryLedgerBackend implements LedgerBackend {
  accounts = new Map<string, AccountState>();
  holds = new Map<number, HoldRecord>();
  hourlyHolds = new Map<string, number>();
  confirmedFraud = new Set<string>();
  processedEvents = new Map<number, { seq: number; type: EventType; counterpartyAccountId: string | null }>();

  constructor(sessionId: string, initialAccounts: Array<{ accountId: string; customerId: string; balance: bigint }>) {
    for (const acc of initialAccounts) {
      this.accounts.set(acc.accountId, {
        sessionId,
        accountId: acc.accountId,
        customerId: acc.customerId,
        balance: acc.balance,
        openingBalance: acc.balance,
        frozen: false,
        frozenAtSeq: null,
      });
    }
  }

  async getLockedAccounts(_sessionId: string, accountIds: string[]) {
    const res = new Map<string, AccountState>();
    for (const id of accountIds) {
      const acc = this.accounts.get(id);
      if (acc) res.set(id, acc);
    }
    return res;
  }

  async updateAccountBalance(_sessionId: string, accountId: string, newBalance: bigint) {
    this.accounts.get(accountId)!.balance = newBalance;
  }

  async markAccountFrozen(_sessionId: string, accountId: string, seq: number) {
    const acc = this.accounts.get(accountId)!;
    acc.frozen = true;
    acc.frozenAtSeq = seq;
  }

  async createHold(hold: Omit<HoldRecord, 'status' | 'resolvedAtSeq'>) {
    this.holds.set(hold.eventSeq, { ...hold, status: 'OPEN', resolvedAtSeq: null });
  }

  async getLockedHold(_sessionId: string, eventSeq: number) {
    return this.holds.get(eventSeq) ?? null;
  }

  async resolveHold(_sessionId: string, eventSeq: number, status: 'RELEASED' | 'CAPTURED', resolvedAtSeq: number) {
    const h = this.holds.get(eventSeq)!;
    h.status = status;
    h.resolvedAtSeq = resolvedAtSeq;
  }

  async getHourlyHoldsUsed(_sessionId: string, dhakaHourKey: string) {
    return this.hourlyHolds.get(dhakaHourKey) ?? 0;
  }

  async incrementHourlyHoldsUsed(_sessionId: string, dhakaHourKey: string) {
    this.hourlyHolds.set(dhakaHourKey, (this.hourlyHolds.get(dhakaHourKey) ?? 0) + 1);
  }

  async addConfirmedFraudPayee(_sessionId: string, counterpartyAccountId: string) {
    this.confirmedFraud.add(counterpartyAccountId);
  }

  async getConfirmedFraudPayees() {
    return new Set(this.confirmedFraud);
  }

  async findProcessedEventBySeq(_sessionId: string, seq: number) {
    return this.processedEvents.get(seq) ?? null;
  }
}

function makeTransfer(seq: number, iso: string, overrides: Partial<TransferEvent> = {}): TransferEvent {
  return {
    session_id: 'S-1',
    seq,
    type: 'TRANSFER',
    ts: iso,
    received_at: iso,
    tsMs: parseDhakaTimestampMs(iso)!,
    customer: {
      id: 'C-1',
      segment: 'SALARIED',
      age_band: '26-35',
      account_age_days: 500,
      last_active_days: 1,
      avg_monthly_out: 20000n,
      home_geo: 'Dhaka',
    },
    account_id: 'A-1',
    amount: 10000n,
    rail: 'NPSB',
    device_id: 'D-1',
    geo: 'Dhaka',
    counterparty: {
      account_id: 'X-1',
      bank: 'BRAC',
      name: 'Payee',
      first_seen: null,
    },
    memo: 'test',
    ...overrides,
  };
}

function emptyRuleset(overrides: Partial<RawRulesetInput> = {}) {
  return compileRuleset({
    version: 'R-1',
    default: { decision: 'APPROVE', reason: 'NONE' },
    rules: [],
    ...overrides,
  });
}

describe('7-step bank decision pipeline and ledger', () => {
  it('follows pipeline precedence: MONEY_IN -> FROZEN -> INSUFFICIENT_FUNDS -> RULES -> HOLD_CAPACITY -> FREEZE', async () => {
    const backend = new InMemoryLedgerBackend('S-1', [
      { accountId: 'A-1', customerId: 'C-1', balance: 5000n },
    ]);
    const ruleset = compileRuleset({
      version: 'R-1',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-HOLD',
          priority: 10,
          enabled: true,
          text: 'If the amount is 2000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.',
        },
        {
          id: 'R-FRZ',
          priority: 20,
          enabled: true,
          text: "If the amount is 4000 Taka or more, decline it as an account takeover, freeze the account, and don't check any further rules.",
        },
      ],
    });

    // Insufficient funds (amount 6000 > 5000) ends at Step 3 (no facts!)
    const insufRes = await runDecisionPipeline({
      sessionId: 'S-1',
      event: makeTransfer(2, '2026-12-10T23:00:00+06:00', { amount: 6000n }),
      holdCapacityPerHour: 1,
      ruleset,
      history: [],
      backend,
    });
    expect(insufRes.decision).toBe('DECLINE');
    expect(insufRes.reason_codes).toEqual(['INSUFFICIENT_FUNDS']);
    expect(insufRes.facts).toBeUndefined();
    expect(insufRes.balance_after).toBe(5000);

    // Trigger R-FRZ (4500 >= 4000) -> DECLINE + FREEZE at Step 6
    const frzRes = await runDecisionPipeline({
      sessionId: 'S-1',
      event: makeTransfer(3, '2026-12-10T23:05:00+06:00', { amount: 4500n }),
      holdCapacityPerHour: 1,
      ruleset,
      history: [],
      backend,
    });
    expect(frzRes.decision).toBe('DECLINE');
    expect(frzRes.actions).toEqual([{ type: 'FREEZE', account_id: 'A-1' }]);
    expect(frzRes.balance_after).toBe(5000);

    // Subsequent money-out on frozen account ends at Step 2 (ACCOUNT_FROZEN), even if insufficient funds!
    const frozenOut = await runDecisionPipeline({
      sessionId: 'S-1',
      event: makeTransfer(4, '2026-12-10T23:06:00+06:00', { amount: 999999n }),
      holdCapacityPerHour: 1,
      ruleset,
      history: [],
      backend,
    });
    expect(frozenOut.decision).toBe('DECLINE');
    expect(frozenOut.reason_codes).toEqual(['ACCOUNT_FROZEN']);
    expect(frozenOut.facts).toBeUndefined();

    // Money-in STILL credits into a frozen account at Step 1!
    const salaryRes = await runDecisionPipeline({
      sessionId: 'S-1',
      event: {
        session_id: 'S-1',
        seq: 5,
        type: 'SALARY_CREDIT',
        ts: '2026-12-10T23:07:00+06:00',
        received_at: '2026-12-10T23:07:00+06:00',
        tsMs: parseDhakaTimestampMs('2026-12-10T23:07:00+06:00')!,
        customer: makeTransfer(5, '2026-12-10T23:07:00+06:00').customer,
        account_id: 'A-1',
        amount: 20000n,
        source: 'Acme Corp',
      },
      holdCapacityPerHour: 1,
      ruleset,
      history: [],
      backend,
    });
    expect(salaryRes.decision).toBe('APPROVE');
    expect(salaryRes.reason_codes).toEqual(['NONE']);
    expect(salaryRes.balance_after).toBe(25000);
  });

  it('handles HOLD capacity exhaustion, non-refund on verdict, INTERNAL transfers, and confirmed_fraud', async () => {
    const backend = new InMemoryLedgerBackend('S-1', [
      { accountId: 'A-1', customerId: 'C-1', balance: 50000n },
      { accountId: 'A-2', customerId: 'C-2', balance: 10000n },
    ]);
    const history: HistoricalEventRecord[] = [];
    const ruleset = compileRuleset({
      version: 'R-1',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-CONFIRMED',
          priority: 5,
          enabled: true,
          text: "If the payee is confirmed as a fraudster, decline it as an account takeover, and don't check any further rules.",
        },
        {
          id: 'R-HOLD',
          priority: 10,
          enabled: true,
          text: 'If the amount is 5000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.',
        },
      ],
    });

    async function process(ev: NightWatchEvent, cap = 1) {
      const res = await runDecisionPipeline({
        sessionId: 'S-1',
        event: ev,
        holdCapacityPerHour: cap,
        ruleset,
        history,
        backend,
      });
      backend.processedEvents.set(ev.seq, {
        seq: ev.seq,
        type: ev.type,
        counterpartyAccountId: ev.type === 'TRANSFER' ? ev.counterparty.account_id : null,
      });
      history.push(eventToHistoricalRecord(ev));
      return res;
    }

    // seq 2: INTERNAL transfer to A-2 -> HOLD (uses 1/1 capacity in 23:00 hour, A-2 NOT credited yet!)
    const t2 = makeTransfer(2, '2026-12-10T23:10:00+06:00', {
      amount: 10000n,
      rail: 'INTERNAL',
      counterparty: { account_id: 'A-2', bank: 'Byte City', name: 'C2', first_seen: null },
    });
    const r2 = await process(t2, 1);
    expect(r2.decision).toBe('HOLD');
    expect(r2.balance_after).toBe(40000);
    expect(backend.accounts.get('A-2')!.balance).toBe(10000n);

    // seq 3: Same Dhaka hour 23:xx -> HOLD turns into APPROVE (HOLD_CAPACITY_EXCEEDED), matched_rules preserved!
    const t3 = makeTransfer(3, '2026-12-10T23:15:00+06:00', {
      amount: 5000n,
      rail: 'INTERNAL',
      counterparty: { account_id: 'A-2', bank: 'Byte City', name: 'C2', first_seen: null },
    });
    const r3 = await process(t3, 1);
    expect(r3.decision).toBe('APPROVE');
    expect(r3.reason_codes).toEqual(['HOLD_CAPACITY_EXCEEDED']);
    expect(r3.matched_rules).toEqual(['R-HOLD']);
    expect(r3.balance_after).toBe(35000);
    expect(backend.accounts.get('A-2')!.balance).toBe(15000n); // credited immediately on APPROVE INTERNAL!

    // seq 4: ANALYST_VERDICT LEGIT on seq 2 -> captures hold & credits A-2! Capacity stays exhausted!
    await process(
      {
        session_id: 'S-1',
        seq: 4,
        type: 'ANALYST_VERDICT',
        ts: '2026-12-10T23:20:00+06:00',
        received_at: '2026-12-10T23:20:00+06:00',
        tsMs: parseDhakaTimestampMs('2026-12-10T23:20:00+06:00')!,
        ref_seq: 2,
        verdict: 'LEGIT',
      },
      1,
    );
    expect(backend.accounts.get('A-2')!.balance).toBe(25000n);
    expect(backend.holds.get(2)!.status).toBe('CAPTURED');

    // seq 5: Repeated verdict FRAUD on seq 2 -> no money change (already CAPTURED), STILL marks A-2 as confirmed_fraud!
    await process(
      {
        session_id: 'S-1',
        seq: 5,
        type: 'ANALYST_VERDICT',
        ts: '2026-12-10T23:21:00+06:00',
        received_at: '2026-12-10T23:21:00+06:00',
        tsMs: parseDhakaTimestampMs('2026-12-10T23:21:00+06:00')!,
        ref_seq: 2,
        verdict: 'FRAUD',
      },
      1,
    );
    expect(backend.accounts.get('A-1')!.balance).toBe(35000n); // unchanged!
    expect(backend.confirmedFraud.has('A-2')).toBe(true);

    // seq 6: Transfer to A-2 in same hour -> R-CONFIRMED fires because confirmed_fraud === true!
    const t6 = makeTransfer(6, '2026-12-10T23:25:00+06:00', {
      amount: 1000n,
      rail: 'INTERNAL',
      counterparty: { account_id: 'A-2', bank: 'Byte City', name: 'C2', first_seen: '2026-12-10' },
    });
    const r6 = await process(t6, 1);
    expect(r6.decision).toBe('DECLINE');
    expect(r6.matched_rules).toEqual(['R-CONFIRMED']);
    expect(r6.facts?.['counterparty.confirmed_fraud']).toBe(true);

    // seq 7: Next hour 00:xx has fresh hold capacity! HOLD -> FRAUD releases amount back to sender!
    const t7 = makeTransfer(7, '2026-12-11T00:05:00+06:00', {
      amount: 6000n,
      counterparty: { account_id: 'X-99', bank: 'BRAC', name: 'Other', first_seen: null },
    });
    const r7 = await process(t7, 1);
    expect(r7.decision).toBe('HOLD');
    expect(r7.balance_after).toBe(29000);

    await process(
      {
        session_id: 'S-1',
        seq: 8,
        type: 'ANALYST_VERDICT',
        ts: '2026-12-11T00:06:00+06:00',
        received_at: '2026-12-11T00:06:00+06:00',
        tsMs: parseDhakaTimestampMs('2026-12-11T00:06:00+06:00')!,
        ref_seq: 7,
        verdict: 'FRAUD',
      },
      1,
    );
    expect(backend.accounts.get('A-1')!.balance).toBe(35000n); // released!
    expect(backend.holds.get(7)!.status).toBe('RELEASED');
  });

  it('rejects unknown source or internal counterparty account with 400 UNKNOWN_ACCOUNT', async () => {
    const backend = new InMemoryLedgerBackend('S-1', [
      { accountId: 'A-1', customerId: 'C-1', balance: 50000n },
    ]);

    await expect(
      runDecisionPipeline({
        sessionId: 'S-1',
        event: makeTransfer(2, '2026-12-10T23:00:00+06:00', { account_id: 'A-MISSING' }),
        holdCapacityPerHour: 5,
        ruleset: emptyRuleset(),
        history: [],
        backend,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'UNKNOWN_ACCOUNT' } satisfies Partial<ApiError>);

    await expect(
      runDecisionPipeline({
        sessionId: 'S-1',
        event: makeTransfer(2, '2026-12-10T23:00:00+06:00', {
          rail: 'INTERNAL',
          counterparty: { account_id: 'A-MISSING', bank: 'Byte City', name: 'C2', first_seen: null },
        }),
        holdCapacityPerHour: 5,
        ruleset: emptyRuleset(),
        history: [],
        backend,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'UNKNOWN_ACCOUNT' } satisfies Partial<ApiError>);
  });
});
