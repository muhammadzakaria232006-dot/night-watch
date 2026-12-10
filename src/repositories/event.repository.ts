import type { EventType } from '../types/events.js';
import type { HistoricalEventRecord } from '../types/features.js';
import { stringifyJsonWithBigInt } from '../utils/json.js';
import type { DbClient } from './db-types.js';

export const eventRepository = {
  async create(
    db: DbClient,
    params: {
      sessionId: string;
      seq: number;
      type: EventType;
      ts: Date;
      tsMs: number;
      accountId: string | null;
      customerId: string | null;
      cardId: string | null;
      deviceId: string | null;
      counterpartyAccountId: string | null;
      beneficiaryAccountId: string | null;
      agentId: string | null;
      amount: bigint | null;
      success: boolean | null;
      memo: string | null;
      method: string | null;
      newDeviceId: string | null;
      counterpartyFirstSeen: string | null;
      decision: string;
      payload: unknown;
    },
  ): Promise<void> {
    await db.event.create({
      data: {
        sessionId: params.sessionId,
        seq: params.seq,
        type: params.type,
        ts: params.ts,
        tsMs: BigInt(params.tsMs),
        accountId: params.accountId,
        customerId: params.customerId,
        cardId: params.cardId,
        deviceId: params.deviceId,
        counterpartyAccountId: params.counterpartyAccountId,
        beneficiaryAccountId: params.beneficiaryAccountId,
        agentId: params.agentId,
        amount: params.amount,
        success: params.success,
        memo: params.memo,
        method: params.method,
        newDeviceId: params.newDeviceId,
        counterpartyFirstSeen: params.counterpartyFirstSeen,
        decision: params.decision,
        payload: stringifyJsonWithBigInt(params.payload),
      },
    });
  },

  async findBySeq(
    db: DbClient,
    sessionId: string,
    seq: number,
  ): Promise<HistoricalEventRecord | null> {
    const row = await db.event.findUnique({
      where: { sessionId_seq: { sessionId, seq } },
    });
    if (!row) return null;
    return {
      seq: row.seq,
      type: row.type as EventType,
      tsMs: Number(row.tsMs),
      accountId: row.accountId,
      customerId: row.customerId,
      cardId: row.cardId,
      deviceId: row.deviceId,
      counterpartyAccountId: row.counterpartyAccountId,
      beneficiaryAccountId: row.beneficiaryAccountId,
      agentId: row.agentId,
      amount: row.amount,
      success: row.success,
      memo: row.memo,
      method: row.method,
      newDeviceId: row.newDeviceId,
      counterpartyFirstSeen: row.counterpartyFirstSeen,
    };
  },

  async getSessionHistoryBeforeSeq(
    db: DbClient,
    sessionId: string,
    beforeSeq: number,
  ): Promise<HistoricalEventRecord[]> {
    const rows = await db.event.findMany({
      where: {
        sessionId,
        seq: { lt: beforeSeq },
      },
      orderBy: { seq: 'asc' },
    });

    return rows.map((row) => ({
      seq: row.seq,
      type: row.type as EventType,
      tsMs: Number(row.tsMs),
      accountId: row.accountId,
      customerId: row.customerId,
      cardId: row.cardId,
      deviceId: row.deviceId,
      counterpartyAccountId: row.counterpartyAccountId,
      beneficiaryAccountId: row.beneficiaryAccountId,
      agentId: row.agentId,
      amount: row.amount,
      success: row.success,
      memo: row.memo,
      method: row.method,
      newDeviceId: row.newDeviceId,
      counterpartyFirstSeen: row.counterpartyFirstSeen,
    }));
  },
};
