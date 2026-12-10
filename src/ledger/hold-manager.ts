import type { AccountState } from '../types/ledger.js';
import { getDhakaHourBucketKey } from '../utils/date-time.js';
import { balanceManager } from './balance-manager.js';
import type { LedgerBackend } from './ledger-backend.js';

export const holdManager = {
  async hasHourlyCapacity(
    backend: LedgerBackend,
    sessionId: string,
    eventTsMs: number,
    capacityPerHour: number,
  ): Promise<boolean> {
    if (capacityPerHour <= 0) {
      return false;
    }
    const hourKey = getDhakaHourBucketKey(eventTsMs);
    const used = await backend.getHourlyHoldsUsed(sessionId, hourKey);
    return used < capacityPerHour;
  },

  async reserveHold(
    backend: LedgerBackend,
    accounts: Map<string, AccountState>,
    params: {
      sessionId: string;
      eventSeq: number;
      eventTsMs: number;
      accountId: string;
      amount: bigint;
      counterpartyAccountId: string | null;
      isInternal: boolean;
    },
  ): Promise<bigint> {
    const balanceAfter = await balanceManager.debit(
      backend,
      accounts,
      params.sessionId,
      params.accountId,
      params.amount,
    );
    await backend.createHold({
      sessionId: params.sessionId,
      eventSeq: params.eventSeq,
      accountId: params.accountId,
      amount: params.amount,
      counterpartyAccountId: params.counterpartyAccountId,
      isInternal: params.isInternal,
    });
    const hourKey = getDhakaHourBucketKey(params.eventTsMs);
    await backend.incrementHourlyHoldsUsed(params.sessionId, hourKey);
    return balanceAfter;
  },
};
