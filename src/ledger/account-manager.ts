import type { MoneyEvent } from '../types/events.js';
import type { AccountState } from '../types/ledger.js';
import { ApiError } from '../utils/errors.js';
import type { LedgerBackend } from './ledger-backend.js';

export const accountManager = {
  getInvolvedAccountIds(event: MoneyEvent): string[] {
    if (event.type === 'TRANSFER' && event.rail === 'INTERNAL') {
      return [...new Set([event.account_id, event.counterparty.account_id])].sort();
    }
    return [event.account_id];
  },

  async loadAndValidateMoneyAccounts(
    backend: LedgerBackend,
    sessionId: string,
    event: MoneyEvent,
  ): Promise<Map<string, AccountState>> {
    const ids = this.getInvolvedAccountIds(event);
    const accounts = await backend.getLockedAccounts(sessionId, ids);

    if (!accounts.has(event.account_id)) {
      throw new ApiError(400, 'UNKNOWN_ACCOUNT');
    }
    if (
      event.type === 'TRANSFER' &&
      event.rail === 'INTERNAL' &&
      !accounts.has(event.counterparty.account_id)
    ) {
      throw new ApiError(400, 'UNKNOWN_ACCOUNT');
    }

    return accounts;
  },
};
