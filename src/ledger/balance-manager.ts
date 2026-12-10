import type { AccountState } from '../types/ledger.js';
import type { LedgerBackend } from './ledger-backend.js';

export const balanceManager = {
  async credit(
    backend: LedgerBackend,
    accounts: Map<string, AccountState>,
    sessionId: string,
    accountId: string,
    amount: bigint,
  ): Promise<bigint> {
    const acc = accounts.get(accountId);
    if (!acc) {
      throw new Error(`Account ${accountId} not loaded in transaction`);
    }
    const nextBalance = acc.balance + amount;
    acc.balance = nextBalance;
    await backend.updateAccountBalance(sessionId, accountId, nextBalance);
    return nextBalance;
  },

  async debit(
    backend: LedgerBackend,
    accounts: Map<string, AccountState>,
    sessionId: string,
    accountId: string,
    amount: bigint,
  ): Promise<bigint> {
    const acc = accounts.get(accountId);
    if (!acc) {
      throw new Error(`Account ${accountId} not loaded in transaction`);
    }
    if (acc.balance < amount) {
      throw new Error(`Insufficient balance on ${accountId}: ${acc.balance} < ${amount}`);
    }
    const nextBalance = acc.balance - amount;
    acc.balance = nextBalance;
    await backend.updateAccountBalance(sessionId, accountId, nextBalance);
    return nextBalance;
  },
};
