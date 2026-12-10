import type { DbClient } from '../repositories/db-types.js';
import { accountRepository } from '../repositories/account.repository.js';
import { eventRepository } from '../repositories/event.repository.js';
import { holdRepository } from '../repositories/hold.repository.js';
import type { LedgerBackend } from './ledger-backend.js';

export function createPrismaLedgerBackend(tx: DbClient): LedgerBackend {
  return {
    getLockedAccounts(sessionId, accountIds) {
      return accountRepository.lockAccountsForUpdate(tx, sessionId, accountIds);
    },
    updateAccountBalance(sessionId, accountId, newBalance) {
      return accountRepository.updateBalance(tx, sessionId, accountId, newBalance);
    },
    async markAccountFrozen(sessionId, accountId, seq) {
      await accountRepository.markFrozen(tx, sessionId, accountId, seq);
      await holdRepository.createFreeze(tx, sessionId, accountId, seq);
    },
    createHold(hold) {
      return holdRepository.createHold(tx, hold);
    },
    getLockedHold(sessionId, eventSeq) {
      return holdRepository.lockHoldBySeq(tx, sessionId, eventSeq);
    },
    resolveHold(sessionId, eventSeq, status, resolvedAtSeq) {
      return holdRepository.resolveHold(tx, sessionId, eventSeq, status, resolvedAtSeq);
    },
    getHourlyHoldsUsed(sessionId, dhakaHourKey) {
      return holdRepository.getHourlyHoldsUsed(tx, sessionId, dhakaHourKey);
    },
    incrementHourlyHoldsUsed(sessionId, dhakaHourKey) {
      return holdRepository.incrementHourlyHoldsUsed(tx, sessionId, dhakaHourKey);
    },
    addConfirmedFraudPayee(sessionId, counterpartyAccountId, verdictSeq, transferSeq) {
      return holdRepository.addConfirmedFraudPayee(
        tx,
        sessionId,
        counterpartyAccountId,
        verdictSeq,
        transferSeq,
      );
    },
    getConfirmedFraudPayees(sessionId) {
      return holdRepository.getConfirmedFraudPayees(tx, sessionId);
    },
    async findProcessedEventBySeq(sessionId, seq) {
      const ev = await eventRepository.findBySeq(tx, sessionId, seq);
      if (!ev) return null;
      return {
        seq: ev.seq,
        type: ev.type,
        counterpartyAccountId: ev.counterpartyAccountId,
      };
    },
  };
}
