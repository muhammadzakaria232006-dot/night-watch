import type { AnalystVerdictEvent } from '../types/events.js';
import { balanceManager } from './balance-manager.js';
import type { LedgerBackend } from './ledger-backend.js';

export const verdictManager = {
  async applyAnalystVerdict(
    backend: LedgerBackend,
    sessionId: string,
    event: AnalystVerdictEvent,
  ): Promise<void> {
    // Only earlier processed events can be resolved (future, skipped, or unknown events have no effect)
    if (event.ref_seq >= event.seq) {
      return;
    }

    const refEvent = await backend.findProcessedEventBySeq(sessionId, event.ref_seq);
    if (!refEvent) {
      return;
    }

    // Problem Statement §10.4: A FRAUD verdict on a TRANSFER confirms the payee as a fraudster,
    // regardless of what we decided about that transfer.
    if (
      event.verdict === 'FRAUD' &&
      refEvent.type === 'TRANSFER' &&
      refEvent.counterpartyAccountId
    ) {
      await backend.addConfirmedFraudPayee(
        sessionId,
        refEvent.counterpartyAccountId,
        event.seq,
        refEvent.seq,
      );
    }

    // Hold resolution: only if stored decision was HOLD and the hold is still OPEN
    const hold = await backend.getLockedHold(sessionId, event.ref_seq);
    if (!hold || hold.status !== 'OPEN') {
      return;
    }

    if (event.verdict === 'FRAUD') {
      const accounts = await backend.getLockedAccounts(sessionId, [hold.accountId]);
      await balanceManager.credit(backend, accounts, sessionId, hold.accountId, hold.amount);
      await backend.resolveHold(sessionId, event.ref_seq, 'RELEASED', event.seq);
      return;
    }

    if (event.verdict === 'LEGIT') {
      if (hold.isInternal && hold.counterpartyAccountId) {
        const accounts = await backend.getLockedAccounts(sessionId, [hold.counterpartyAccountId]);
        await balanceManager.credit(
          backend,
          accounts,
          sessionId,
          hold.counterpartyAccountId,
          hold.amount,
        );
      }
      await backend.resolveHold(sessionId, event.ref_seq, 'CAPTURED', event.seq);
    }
  },
};
