import type { AccountState } from '../types/ledger.js';
import type { LedgerBackend } from './ledger-backend.js';

export const freezeManager = {
  async freezeAccount(
    backend: LedgerBackend,
    accounts: Map<string, AccountState>,
    sessionId: string,
    accountId: string,
    seq: number,
  ): Promise<void> {
    const acc = accounts.get(accountId);
    if (acc) {
      acc.frozen = true;
      acc.frozenAtSeq = seq;
    }
    await backend.markAccountFrozen(sessionId, accountId, seq);
  },
};
