import { Prisma } from '@prisma/client';
import type { AccountState } from '../types/ledger.js';
import type { DbClient } from './db-types.js';

export const accountRepository = {
  async createMany(
    db: DbClient,
    accounts: Array<{
      sessionId: string;
      accountId: string;
      customerId: string;
      balance: bigint;
      openingBalance: bigint;
    }>,
  ): Promise<void> {
    if (accounts.length === 0) return;
    await db.account.createMany({ data: accounts });
  },

  async findByAccountId(
    db: DbClient,
    sessionId: string,
    accountId: string,
  ): Promise<AccountState | null> {
    const row = await db.account.findUnique({
      where: { sessionId_accountId: { sessionId, accountId } },
    });
    if (!row) return null;
    return {
      sessionId: row.sessionId,
      accountId: row.accountId,
      customerId: row.customerId,
      balance: row.balance,
      openingBalance: row.openingBalance,
      frozen: row.frozen,
      frozenAtSeq: row.frozenAtSeq,
    };
  },

  async lockAccountsForUpdate(
    db: DbClient,
    sessionId: string,
    accountIds: string[],
  ): Promise<Map<string, AccountState>> {
    const sortedUnique = [...new Set(accountIds)].sort();
    const result = new Map<string, AccountState>();
    if (sortedUnique.length === 0) return result;

    const rows = await db.$queryRaw<
      Array<{
        session_id: string;
        account_id: string;
        customer_id: string;
        balance: bigint;
        opening_balance: bigint;
        frozen: boolean;
        frozen_at_seq: number | null;
      }>
    >(
      Prisma.sql`SELECT session_id, account_id, customer_id, balance, opening_balance, frozen, frozen_at_seq FROM accounts WHERE session_id = ${sessionId} AND account_id IN (${Prisma.join(sortedUnique)}) ORDER BY account_id ASC FOR UPDATE`,
    );

    for (const row of rows) {
      result.set(row.account_id, {
        sessionId: row.session_id,
        accountId: row.account_id,
        customerId: row.customer_id,
        balance: BigInt(row.balance),
        openingBalance: BigInt(row.opening_balance),
        frozen: row.frozen,
        frozenAtSeq: row.frozen_at_seq,
      });
    }
    return result;
  },

  async updateBalance(
    db: DbClient,
    sessionId: string,
    accountId: string,
    newBalance: bigint,
  ): Promise<void> {
    await db.account.update({
      where: { sessionId_accountId: { sessionId, accountId } },
      data: { balance: newBalance },
    });
  },

  async markFrozen(
    db: DbClient,
    sessionId: string,
    accountId: string,
    seq: number,
  ): Promise<void> {
    await db.account.update({
      where: { sessionId_accountId: { sessionId, accountId } },
      data: { frozen: true, frozenAtSeq: seq },
    });
  },
};
