import type { EventType } from '../types/events.js';
import type { AccountState, HoldRecord } from '../types/ledger.js';

export interface LedgerBackend {
  getLockedAccounts(sessionId: string, accountIds: string[]): Promise<Map<string, AccountState>>;
  updateAccountBalance(sessionId: string, accountId: string, newBalance: bigint): Promise<void>;
  markAccountFrozen(sessionId: string, accountId: string, seq: number): Promise<void>;
  createHold(hold: Omit<HoldRecord, 'status' | 'resolvedAtSeq'>): Promise<void>;
  getLockedHold(sessionId: string, eventSeq: number): Promise<HoldRecord | null>;
  resolveHold(
    sessionId: string,
    eventSeq: number,
    status: 'RELEASED' | 'CAPTURED',
    resolvedAtSeq: number,
  ): Promise<void>;
  getHourlyHoldsUsed(sessionId: string, dhakaHourKey: string): Promise<number>;
  incrementHourlyHoldsUsed(sessionId: string, dhakaHourKey: string): Promise<void>;
  addConfirmedFraudPayee(
    sessionId: string,
    counterpartyAccountId: string,
    verdictSeq: number,
    transferSeq: number,
  ): Promise<void>;
  getConfirmedFraudPayees(sessionId: string): Promise<Set<string>>;
  findProcessedEventBySeq(
    sessionId: string,
    seq: number,
  ): Promise<{
    seq: number;
    type: EventType;
    counterpartyAccountId: string | null;
  } | null>;
}
