import { describe, expect, it } from 'vitest';
import {
  BUILTIN_FACT_DEFINITIONS,
  FEATURE_DEFINITIONS,
  computeBuiltinFact,
  computeFeatureValue,
  eventToHistoricalRecord,
  resolveFactsForEvent,
} from '../../features/feature-engine.js';
import type {
  BeneficiaryAddEvent,
  BillPayEvent,
  CardTxnEvent,
  CustomerBlock,
  DeviceChangeEvent,
  LoginEvent,
  MfsCashoutEvent,
  NightWatchEvent,
  PasswordResetEvent,
  SimSwapEvent,
  TransferEvent,
} from '../../types/events.js';
import type { HistoricalEventRecord } from '../../types/features.js';
import { parseDhakaTimestampMs } from '../../utils/date-time.js';

function customer(overrides: Partial<CustomerBlock> = {}): CustomerBlock {
  return {
    id: 'C-1',
    segment: 'SALARIED',
    age_band: '26-35',
    account_age_days: 500,
    last_active_days: 2,
    avg_monthly_out: 30000n,
    home_geo: 'Rajshahi',
    ...overrides,
  };
}

function ts(iso: string): { ts: string; tsMs: number } {
  return { ts: iso, tsMs: parseDhakaTimestampMs(iso)! };
}

function makeTransfer(
  seq: number,
  iso: string,
  overrides: Partial<TransferEvent> = {},
): TransferEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'TRANSFER',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    account_id: 'A-1',
    amount: 5000n,
    rail: 'NPSB',
    device_id: 'D-1',
    geo: 'Dhaka',
    counterparty: {
      account_id: 'X-1',
      bank: 'BRAC',
      name: 'Payee',
      first_seen: null,
    },
    memo: 'note',
    ...overrides,
  };
}

function makeMfs(seq: number, iso: string, overrides: Partial<MfsCashoutEvent> = {}): MfsCashoutEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'MFS_CASHOUT',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    account_id: 'A-1',
    amount: 2000n,
    agent_id: 'AG-1',
    geo: 'Dhaka',
    memo: 'cash',
    ...overrides,
  };
}

function makeCard(seq: number, iso: string, overrides: Partial<CardTxnEvent> = {}): CardTxnEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'CARD_TXN',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    account_id: 'A-1',
    amount: 100n,
    card_id: 'CARD-1',
    merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' },
    entry_mode: 'POS',
    ...overrides,
  };
}

function makeBill(seq: number, iso: string, overrides: Partial<BillPayEvent> = {}): BillPayEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'BILL_PAY',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    account_id: 'A-1',
    amount: 1500n,
    biller_category: 'ELECTRICITY',
    ...overrides,
  };
}

function makeLogin(seq: number, iso: string, overrides: Partial<LoginEvent> = {}): LoginEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'LOGIN',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    device_id: 'D-1',
    geo: 'Dhaka',
    success: false,
    ...overrides,
  };
}

function makeSimSwap(seq: number, iso: string): SimSwapEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'SIM_SWAP',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
  };
}

function makeDeviceChange(
  seq: number,
  iso: string,
  newDeviceId = 'D-NEW',
): DeviceChangeEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'DEVICE_CHANGE',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    old_device_id: 'D-OLD',
    new_device_id: newDeviceId,
  };
}

function makePasswordReset(seq: number, iso: string, method = 'SMS_OTP'): PasswordResetEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'PASSWORD_RESET',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    device_id: 'D-1',
    method,
  };
}

function makeBeneficiaryAdd(
  seq: number,
  iso: string,
  accountId = 'X-1',
): BeneficiaryAddEvent {
  const { ts: t, tsMs } = ts(iso);
  return {
    session_id: 'S-1',
    seq,
    type: 'BENEFICIARY_ADD',
    ts: t,
    received_at: t,
    tsMs,
    customer: customer(),
    beneficiary: { account_id: accountId, bank: 'BRAC', name: 'Payee' },
  };
}

function hist(events: NightWatchEvent[]): HistoricalEventRecord[] {
  return events.map(eventToHistoricalRecord);
}

describe('feature registry completeness', () => {
  it('defines exactly 8 built-in facts and all 49 f.* features', () => {
    expect(Object.keys(BUILTIN_FACT_DEFINITIONS)).toHaveLength(8);
    expect(Object.keys(FEATURE_DEFINITIONS)).toHaveLength(49);
  });
});

describe('built-in facts', () => {
  it('computes all 8 built-in facts including missingness rules', () => {
    const benAdd = makeBeneficiaryAdd(2, '2026-12-10T22:50:10+06:00', 'X-1');
    const transfer = makeTransfer(5, '2026-12-10T23:05:00+06:00', {
      amount: 10000n,
      geo: 'Rajshahi',
      counterparty: { account_id: 'X-1', bank: 'BRAC', name: 'Payee', first_seen: '2026-12-08' },
      customer: customer({ avg_monthly_out: 0n, home_geo: 'Rajshahi' }),
    });

    const ctx = {
      event: transfer,
      accountBalanceBefore: 75000n,
      history: hist([benAdd]),
      confirmedFraudPayees: new Set(['X-1']),
      enabledFactKeys: Object.keys(BUILTIN_FACT_DEFINITIONS),
    };

    expect(computeBuiltinFact('account.balance', ctx)).toBe(75000);
    expect(computeBuiltinFact('txn.hour', ctx)).toBe(23);
    expect(computeBuiltinFact('txn.geo_is_home', ctx)).toBe(true);
    // max(1, 0) = 1 -> 10000 * 100 / 1 = 1000000
    expect(computeBuiltinFact('txn.amount_pct_of_monthly_avg', ctx)).toBe(1000000);
    expect(computeBuiltinFact('counterparty.is_new', ctx)).toBe(false);
    expect(computeBuiltinFact('counterparty.first_seen_days', ctx)).toBe(2);
    expect(computeBuiltinFact('counterparty.confirmed_fraud', ctx)).toBe(true);
    // 23:05:00 - 22:50:10 = 14m50s -> floored to 14
    expect(computeBuiltinFact('counterparty.mins_since_beneficiary_add', ctx)).toBe(14);

    // CARD_TXN has no geo -> txn.geo_is_home and counterparty.* must be null
    const card = makeCard(6, '2026-12-10T23:10:00+06:00');
    const cardCtx = { ...ctx, event: card };
    expect(computeBuiltinFact('txn.geo_is_home', cardCtx)).toBeNull();
    expect(computeBuiltinFact('counterparty.is_new', cardCtx)).toBeNull();
    expect(computeBuiltinFact('counterparty.first_seen_days', cardCtx)).toBeNull();
    expect(computeBuiltinFact('counterparty.confirmed_fraud', cardCtx)).toBeNull();
    expect(computeBuiltinFact('counterparty.mins_since_beneficiary_add', cardCtx)).toBeNull();
  });

  it('prunes responseFacts to enabled facts only and never echoes event.* fields', () => {
    const transfer = makeTransfer(3, '2026-12-10T23:10:00+06:00');
    const { factMap, responseFacts } = resolveFactsForEvent({
      event: transfer,
      accountBalanceBefore: 50000n,
      history: [],
      confirmedFraudPayees: new Set(),
      enabledFactKeys: ['counterparty.is_new', 'f.mins_since_sim_swap'],
    });

    expect(factMap.get('event.amount')).toBe(5000);
    expect(responseFacts).toEqual({
      'counterparty.is_new': true,
      'f.mins_since_sim_swap': null,
    });
    expect('event.amount' in responseFacts).toBe(false);
  });
});

describe('all 49 f.* features', () => {
  it('computes MFS, bill, and outgoing count/sum/max/mins_since features accurately', () => {
    // Current event at 23:00:00
    const t0 = '2026-12-10T23:00:00+06:00';
    const history = hist([
      // At t - 90m (inclusive start): 21:30:00
      makeMfs(1, '2026-12-10T21:30:00+06:00', { agent_id: 'AG-1', amount: 3000n }),
      // At t - 90m - 1s (outside 90m): 21:29:59
      makeMfs(2, '2026-12-10T21:29:59+06:00', { agent_id: 'AG-OUTSIDE', amount: 9000n }),
      // At t - 60m: 22:00:00
      makeTransfer(3, '2026-12-10T22:00:00+06:00', { amount: 12000n, memo: 'first' }),
      // At t - 45m: 22:15:00
      makeMfs(4, '2026-12-10T22:15:00+06:00', { agent_id: 'AG-2', amount: 7500n, memo: 'mfs-last' }),
      // At t - 30m: 22:30:00
      makeTransfer(5, '2026-12-10T22:30:00+06:00', {
        amount: 8000n,
        memo: null, // Latest transfer has no memo!
        counterparty: { account_id: 'X-1', bank: 'BRAC', name: 'P', first_seen: '2026-12-01' },
      }),
      // At t - 25m: 22:35:00
      makeBill(6, '2026-12-10T22:35:00+06:00', { amount: 500n }),
      // At t - 20m: 22:40:00
      makeBill(7, '2026-12-10T22:40:00+06:00', { amount: 600n }),
      // At t - 15m: 22:45:00
      makeCard(8, '2026-12-10T22:45:00+06:00', { amount: 100n }),
      // At t - 10m: 22:50:00
      makeMfs(9, '2026-12-10T22:50:00+06:00', { agent_id: 'AG-1', amount: 1500n, memo: 'mfs-memo' }),
      // Different account should not count for account_id features, but DOES count for cash_count_60m (same customer!)
      makeMfs(10, '2026-12-10T22:52:00+06:00', { account_id: 'A-OTHER', agent_id: 'AG-X', amount: 100n }),
    ]);

    const curMfs = makeMfs(11, t0, { agent_id: 'AG-NEW', amount: 4000n });

    // Current event counts in f.agents_90m (AG-1, AG-2, AG-NEW = 3; AG-OUTSIDE excluded; A-OTHER excluded)
    expect(computeFeatureValue('f.agents_90m', curMfs, history)).toBe(3);
    expect(computeFeatureValue('f.bills_20m', curMfs, history)).toBe(1); // seq 7 at 22:40 (seq 6 at 22:35 is 25m ago)
    expect(computeFeatureValue('f.cash_count_60m', curMfs, history)).toBe(3); // seq 4, 9, 10 (same customer!)
    expect(computeFeatureValue('f.cash_max_45m', curMfs, history)).toBe(7500); // seq 4 (7500), seq 9 (1500)
    expect(computeFeatureValue('f.cashouts_10m', curMfs, history)).toBe(1); // seq 9 at 22:50
    expect(computeFeatureValue('f.out_count_10m', curMfs, history)).toBe(1); // seq 9
    expect(computeFeatureValue('f.out_count_15m', curMfs, history)).toBe(2); // seq 8, 9
    expect(computeFeatureValue('f.out_count_20m', curMfs, history)).toBe(3); // seq 7, 8, 9
    expect(computeFeatureValue('f.out_count_25m', curMfs, history)).toBe(4); // seq 6, 7, 8, 9
    expect(computeFeatureValue('f.out_count_30m', curMfs, history)).toBe(5); // seq 5, 6, 7, 8, 9
    expect(computeFeatureValue('f.out_cnt_60m', curMfs, history)).toBe(7); // seq 3, 4, 5, 6, 7, 8, 9
    expect(computeFeatureValue('f.out_sum_15m', curMfs, history)).toBe(1600); // 100 + 1500
    expect(computeFeatureValue('f.out_sum_30m', curMfs, history)).toBe(10700); // 8000+500+600+100+1500
    expect(computeFeatureValue('f.out_sum_30m_inc', curMfs, history)).toBe(14700); // + 4000 current!
    expect(computeFeatureValue('f.out_sum_60m', curMfs, history)).toBe(30200); // + 12000 + 7500
    expect(computeFeatureValue('f.out_sum_90m', curMfs, history)).toBe(33200); // + 3000 at 21:30
    expect(computeFeatureValue('f.out_new_sum_90m', curMfs, history)).toBe(12000); // seq 3 only (seq 5 has first_seen)
    expect(computeFeatureValue('f.tr_max_60m', curMfs, history)).toBe(12000); // seq 3 (12000), seq 5 (8000)
    expect(computeFeatureValue('f.last_memo', curMfs, history)).toBeNull(); // seq 5 memo is null!
    expect(computeFeatureValue('f.last_out_memo', curMfs, history)).toBe('mfs-memo'); // seq 9 memo
    expect(computeFeatureValue('f.mins_since_out', curMfs, history)).toBe(10); // seq 9 at 22:50
  });

  it('computes all card, login, device, and counterparty features accurately', () => {
    const t0 = '2026-12-10T23:00:00+06:00';
    const history = hist([
      makeCard(1, '2026-12-10T21:00:00+06:00', { amount: 9000n }), // 120m ago inclusive
      makeCard(2, '2026-12-10T22:30:00+06:00', { amount: 3000n }), // 30m ago inclusive
      makeCard(3, '2026-12-10T22:45:00+06:00', { amount: 50n }),   // 15m ago inclusive
      makeCard(4, '2026-12-10T22:50:00+06:00', { amount: 100n }),  // 10m ago inclusive
      makeCard(5, '2026-12-10T22:55:00+06:00', { amount: 250n }),  // 5m ago inclusive
      makeLogin(6, '2026-12-10T22:00:00+06:00', { device_id: 'D-1', success: false }), // 60m
      makeLogin(7, '2026-12-10T22:15:00+06:00', { device_id: 'D-2', success: false }), // 45m
      makeLogin(8, '2026-12-10T22:30:00+06:00', { device_id: 'D-1', success: false }), // 30m
      makeLogin(9, '2026-12-10T22:35:00+06:00', { device_id: 'D-1', success: false }), // 25m
      makeLogin(10, '2026-12-10T22:40:00+06:00', { device_id: 'D-3', success: true }), // 20m (success!)
      makeLogin(11, '2026-12-10T22:41:00+06:00', {
        customer: customer({ id: 'C-OTHER' }),
        device_id: 'D-1',
        success: false,
      }),
      makeTransfer(12, '2026-12-10T22:10:00+06:00', {
        account_id: 'A-1',
        device_id: 'D-1',
        amount: 10000n,
        counterparty: { account_id: 'X-1', bank: 'B', name: 'N', first_seen: null },
      }),
      makeTransfer(13, '2026-12-10T22:20:00+06:00', {
        account_id: 'A-2',
        customer: customer({ id: 'C-2' }),
        device_id: 'D-1',
        amount: 20000n,
        counterparty: { account_id: 'X-1', bank: 'B', name: 'N', first_seen: null },
      }),
      makeTransfer(14, '2026-12-10T22:45:00+06:00', {
        account_id: 'A-3',
        customer: customer({ id: 'C-3' }),
        device_id: 'D-2',
        amount: 5000n,
        counterparty: { account_id: 'X-1', bank: 'B', name: 'N', first_seen: null },
      }),
      makeSimSwap(15, '2026-12-10T22:48:30+06:00'),
      makeDeviceChange(16, '2026-12-10T22:50:30+06:00', 'D-FINAL'),
      makePasswordReset(17, '2026-12-10T22:52:45+06:00', 'CALL_CENTER'),
    ]);

    const curCard = makeCard(18, t0, { amount: 12000n, card_id: 'CARD-1' });
    expect(computeFeatureValue('f.card_cnt_5m', curCard, history)).toBe(1);
    expect(computeFeatureValue('f.card_count_10m', curCard, history)).toBe(2);
    expect(computeFeatureValue('f.card_txn_15m', curCard, history)).toBe(3);
    expect(computeFeatureValue('f.card_30m', curCard, history)).toBe(4);
    expect(computeFeatureValue('f.card_max_30m', curCard, history)).toBe(3000);
    expect(computeFeatureValue('f.card_max_120m', curCard, history)).toBe(12000); // current counts!
    expect(computeFeatureValue('f.small_card_10m', curCard, history)).toBe(1); // seq 4 (100 <= 100), seq 5 (250 > 100)

    const curTransfer = makeTransfer(19, t0, {
      account_id: 'A-4',
      customer: customer({ id: 'C-1' }),
      device_id: 'D-1',
      amount: 1000n,
      counterparty: { account_id: 'X-1', bank: 'B', name: 'N', first_seen: null },
    });

    // Missing grouping key on non-matching event types -> null!
    expect(computeFeatureValue('f.card_30m', curTransfer, history)).toBeNull();
    expect(computeFeatureValue('f.cp_senders_30m', curCard, history)).toBeNull();
    expect(computeFeatureValue('f.dev_fail_30m', curCard, history)).toBeNull();

    // Customer & device features on curTransfer
    expect(computeFeatureValue('f.failed_logins_20m', curTransfer, history)).toBe(0);
    expect(computeFeatureValue('f.failed_25m', curTransfer, history)).toBe(1); // seq 9
    expect(computeFeatureValue('f.failed_logins_30m', curTransfer, history)).toBe(2); // seq 8, 9
    expect(computeFeatureValue('f.failed_logins_45m', curTransfer, history)).toBe(3); // seq 7, 8, 9
    expect(computeFeatureValue('f.failed_logins_60m', curTransfer, history)).toBe(4); // seq 6, 7, 8, 9
    expect(computeFeatureValue('f.devices_60m', curTransfer, history)).toBe(3); // D-1, D-2, D-3
    expect(computeFeatureValue('f.cust_amt_60m', curTransfer, history)).toBe(10000); // seq 12 (logins skipped)
    expect(computeFeatureValue('f.dev_big_60m', curTransfer, history)).toBe(2); // seq 12, 13 (D-1, >=10000)
    expect(computeFeatureValue('f.dev_fail_30m', curTransfer, history)).toBe(3); // seq 8, 9, 11 (D-1)
    expect(computeFeatureValue('f.dev_people_60m', curTransfer, history)).toBe(3); // C-1, C-OTHER, C-2 on D-1

    // Time-since & latest-field features
    expect(computeFeatureValue('f.mins_since_sim_swap', curTransfer, history)).toBe(11);
    expect(computeFeatureValue('f.mins_since_device_change', curTransfer, history)).toBe(9);
    expect(computeFeatureValue('f.mins_since_reset', curTransfer, history)).toBe(7);
    expect(computeFeatureValue('f.mins_since_fail', curTransfer, history)).toBe(25); // seq 9 at 22:35
    expect(computeFeatureValue('f.mins_since_login', curTransfer, history)).toBe(20); // seq 10 at 22:40
    expect(computeFeatureValue('f.new_device', curTransfer, history)).toBe('D-FINAL');
    expect(computeFeatureValue('f.last_reset_method', curTransfer, history)).toBe('CALL_CENTER');

    // Counterparty sender distinct counts (current A-4 counts in 15m/30m/60m_inc, NOT in f.payers_60m!)
    expect(computeFeatureValue('f.senders_15m', curTransfer, history)).toBe(2); // seq 14 (A-3) + current (A-4)
    expect(computeFeatureValue('f.cp_senders_30m', curTransfer, history)).toBe(2); // seq 14 (A-3) + current (A-4)
    expect(computeFeatureValue('f.senders_to_cp_60m', curTransfer, history)).toBe(4); // A-1, A-2, A-3, A-4
    expect(computeFeatureValue('f.payers_60m', curTransfer, history)).toBe(3); // A-1, A-2, A-3
  });

  it('returns empty defaults (0 vs null) when history is empty', () => {
    const curTransfer = makeTransfer(1, '2026-12-10T23:00:00+06:00');
    const curCard = makeCard(2, '2026-12-10T23:00:00+06:00');
    const curMfs = makeMfs(3, '2026-12-10T23:00:00+06:00');

    for (const [keyword, def] of Object.entries(FEATURE_DEFINITIONS)) {
      const ev =
        def.groupingKey === 'card_id'
          ? curCard
          : def.sourceEventTypes.includes('MFS_CASHOUT') && !def.sourceEventTypes.includes('TRANSFER')
            ? curMfs
            : curTransfer;

      const val = computeFeatureValue(keyword, ev, []);
      if (def.includeCurrentEvent) {
        if (keyword === 'f.card_max_120m') expect(val).toBe(100);
        else if (keyword === 'f.out_sum_30m_inc') expect(val).toBe(5000);
        else expect(val).toBe(1);
      } else {
        expect(val).toBe(def.emptyValue);
      }
    }

    // Current event with valid grouping key that does not qualify (e.g., BILL_PAY has account_id but is not MFS_CASHOUT)
    const curBill = makeBill(4, '2026-12-10T23:00:00+06:00');
    expect(computeFeatureValue('f.agents_90m', curBill, [])).toBe(0);
  });
});
