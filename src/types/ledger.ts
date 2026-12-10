export type HoldStatus = 'OPEN' | 'RELEASED' | 'CAPTURED';

export interface AccountState {
  sessionId: string;
  accountId: string;
  customerId: string;
  balance: bigint;
  openingBalance: bigint;
  frozen: boolean;
  frozenAtSeq: number | null;
}

export interface HoldRecord {
  sessionId: string;
  eventSeq: number;
  accountId: string;
  amount: bigint;
  counterpartyAccountId: string | null;
  isInternal: boolean;
  status: HoldStatus;
  resolvedAtSeq: number | null;
}
