import type { HoldRecord, HoldStatus } from '../types/ledger.js';
import type { DbClient } from './db-types.js';

export const holdRepository = {
  async createHold(
    db: DbClient,
    hold: Omit<HoldRecord, 'status' | 'resolvedAtSeq'>,
  ): Promise<void> {
    await db.hold.create({
      data: {
        sessionId: hold.sessionId,
        eventSeq: hold.eventSeq,
        accountId: hold.accountId,
        amount: hold.amount,
        counterpartyAccountId: hold.counterpartyAccountId,
        isInternal: hold.isInternal,
        status: 'OPEN',
      },
    });
  },

  async lockHoldBySeq(
    db: DbClient,
    sessionId: string,
    eventSeq: number,
  ): Promise<HoldRecord | null> {
    const rows = await db.$queryRaw<
      Array<{
        session_id: string;
        event_seq: number;
        account_id: string;
        amount: bigint;
        counterparty_account_id: string | null;
        is_internal: boolean;
        status: string;
        resolved_at_seq: number | null;
      }>
    >`SELECT session_id, event_seq, account_id, amount, counterparty_account_id, is_internal, status, resolved_at_seq FROM holds WHERE session_id = ${sessionId} AND event_seq = ${eventSeq} FOR UPDATE`;

    const row = rows[0];
    if (!row) return null;
    return {
      sessionId: row.session_id,
      eventSeq: row.event_seq,
      accountId: row.account_id,
      amount: BigInt(row.amount),
      counterpartyAccountId: row.counterparty_account_id,
      isInternal: row.is_internal,
      status: row.status as HoldStatus,
      resolvedAtSeq: row.resolved_at_seq,
    };
  },

  async resolveHold(
    db: DbClient,
    sessionId: string,
    eventSeq: number,
    status: 'RELEASED' | 'CAPTURED',
    resolvedAtSeq: number,
  ): Promise<void> {
    await db.hold.update({
      where: { sessionId_eventSeq: { sessionId, eventSeq } },
      data: { status, resolvedAtSeq },
    });
  },

  async getHourlyHoldsUsed(
    db: DbClient,
    sessionId: string,
    dhakaHourKey: string,
  ): Promise<number> {
    const row = await db.hourlyHoldUsage.findUnique({
      where: { sessionId_dhakaHourKey: { sessionId, dhakaHourKey } },
    });
    return row?.holdsUsed ?? 0;
  },

  async incrementHourlyHoldsUsed(
    db: DbClient,
    sessionId: string,
    dhakaHourKey: string,
  ): Promise<void> {
    await db.hourlyHoldUsage.upsert({
      where: { sessionId_dhakaHourKey: { sessionId, dhakaHourKey } },
      create: { sessionId, dhakaHourKey, holdsUsed: 1 },
      update: { holdsUsed: { increment: 1 } },
    });
  },

  async createFreeze(
    db: DbClient,
    sessionId: string,
    accountId: string,
    triggeredAtSeq: number,
  ): Promise<void> {
    await db.freeze.upsert({
      where: { sessionId_accountId: { sessionId, accountId } },
      create: { sessionId, accountId, triggeredAtSeq },
      update: {},
    });
  },

  async addConfirmedFraudPayee(
    db: DbClient,
    sessionId: string,
    counterpartyAccountId: string,
    verdictSeq: number,
    transferSeq: number,
  ): Promise<void> {
    await db.confirmedFraudPayee.upsert({
      where: {
        sessionId_counterpartyAccountId: { sessionId, counterpartyAccountId },
      },
      create: { sessionId, counterpartyAccountId, verdictSeq, transferSeq },
      update: {},
    });
  },

  async getConfirmedFraudPayees(db: DbClient, sessionId: string): Promise<Set<string>> {
    const rows = await db.confirmedFraudPayee.findMany({
      where: { sessionId },
      select: { counterpartyAccountId: true },
    });
    return new Set(rows.map((r) => r.counterpartyAccountId));
  },
};
