import type { MoneyInEvent, MoneyOutEvent } from '../types/events.js';
import type { AccountState } from '../types/ledger.js';
import { balanceManager } from './balance-manager.js';
import type { LedgerBackend } from './ledger-backend.js';

export const transferManager = {
  async applyMoneyIn(
    backend: LedgerBackend,
    accounts: Map<string, AccountState>,
    sessionId: string,
    event: MoneyInEvent,
  ): Promise<bigint> {
    return balanceManager.credit(backend, accounts, sessionId, event.account_id, event.amount);
  },

  async applyApprovedMoneyOut(
    backend: LedgerBackend,
    accounts: Map<string, AccountState>,
    sessionId: string,
    event: MoneyOutEvent,
  ): Promise<bigint> {
    const senderBalanceAfter = await balanceManager.debit(
      backend,
      accounts,
      sessionId,
      event.account_id,
      event.amount,
    );

    if (event.type === 'TRANSFER' && event.rail === 'INTERNAL') {
      await balanceManager.credit(
        backend,
        accounts,
        sessionId,
        event.counterparty.account_id,
        event.amount,
      );
      // Re-read sender account balance in case of self-transfer (same account_id & counterparty.account_id)
      return accounts.get(event.account_id)!.balance;
    }

    return senderBalanceAfter;
  },
};
