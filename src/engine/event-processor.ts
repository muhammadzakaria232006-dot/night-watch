import { Prisma, type PrismaClient } from '@prisma/client';
import type { DecideHandler } from '../controllers/decide.controller.js';
import { eventToHistoricalRecord } from '../features/feature-calculator.js';
import { createPrismaLedgerBackend } from '../ledger/prisma-ledger-backend.js';
import { accountRepository } from '../repositories/account.repository.js';
import { eventRepository } from '../repositories/event.repository.js';
import { sessionRepository } from '../repositories/session.repository.js';
import type { DecideResult } from '../types/decisions.js';
import { MONEY_IN_TYPES, MONEY_OUT_TYPES, type MoneyEvent, type NightWatchEvent } from '../types/events.js';
import { ApiError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { runDecisionPipeline } from './decision-engine.js';
import { eventOrderer, SessionProgressNotifier } from './event-orderer.js';
import { buildCanonicalPayloadInfo, idempotencyManager } from './idempotency-manager.js';
import { sessionManager } from './session-manager.js';

const MAX_HTTP_WAIT_MS = 7000;

export class EventProcessor implements DecideHandler {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly notifier: SessionProgressNotifier,
  ) {}

  async handleEvent(event: NightWatchEvent, rawPayload: unknown): Promise<DecideResult> {
    const payloadInfo = buildCanonicalPayloadInfo(rawPayload);

    if (event.type === 'SESSION_START') {
      return this.processSessionStart(event, payloadInfo);
    }

    // 1. Stateless pre-checks: session existence and account existence (never consume seq on 400!)
    const session = await sessionRepository.findById(this.prisma, event.session_id);
    if (!session) {
      throw new ApiError(400, 'UNKNOWN_SESSION');
    }

    if (MONEY_IN_TYPES.has(event.type) || MONEY_OUT_TYPES.has(event.type)) {
      const moneyEvent = event as MoneyEvent;
      const srcAcc = await accountRepository.findByAccountId(
        this.prisma,
        event.session_id,
        moneyEvent.account_id,
      );
      if (!srcAcc) {
        throw new ApiError(400, 'UNKNOWN_ACCOUNT');
      }
      if (moneyEvent.type === 'TRANSFER' && moneyEvent.rail === 'INTERNAL') {
        const dstAcc = await accountRepository.findByAccountId(
          this.prisma,
          event.session_id,
          moneyEvent.counterparty.account_id,
        );
        if (!dstAcc) {
          throw new ApiError(400, 'UNKNOWN_ACCOUNT');
        }
      }
    }

    // 2. Fast-path idempotency / stale check before entering barrier
    const fastStored = await idempotencyManager.checkStoredResponse(
      this.prisma,
      event.session_id,
      event.seq,
      payloadInfo,
    );
    if (fastStored) {
      return fastStored;
    }
    const fastSkipped = await this.prisma.skippedSeq.findUnique({
      where: { sessionId_seq: { sessionId: event.session_id, seq: event.seq } },
    });
    if (fastSkipped || event.seq < session.nextSeq) {
      throw new ApiError(409, 'STALE_SEQ');
    }

    // 3. Sequence ordering barrier with bounded gap_timeout_ms wait
    const waitStartedAt = Date.now();

    while (true) {
      const outcome = await this.tryExecuteInOrder(event, payloadInfo);
      if (outcome.done) {
        this.notifier.notifyLocal(event.session_id);
        return outcome.result;
      }

      const elapsed = Date.now() - waitStartedAt;
      if (elapsed >= MAX_HTTP_WAIT_MS) {
        throw new ApiError(409, 'STALE_SEQ');
      }

      const sleepMs = Math.min(outcome.waitMs, MAX_HTTP_WAIT_MS - elapsed);
      await this.notifier.waitForProgress(event.session_id, sleepMs);
    }
  }

  private async processSessionStart(
    event: Extract<NightWatchEvent, { type: 'SESSION_START' }>,
    payloadInfo: ReturnType<typeof buildCanonicalPayloadInfo>,
  ): Promise<DecideResult> {
    try {
      const result = await this.prisma.$transaction(
        (tx) => sessionManager.handleSessionStart(tx, event, payloadInfo),
        { timeout: 10000 },
      );
      this.notifier.notifyLocal(event.session_id);
      return result;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        // Concurrent duplicate SESSION_START race: replay stored response or 409 PAYLOAD_MISMATCH
        const stored = await idempotencyManager.checkStoredResponse(
          this.prisma,
          event.session_id,
          event.seq,
          payloadInfo,
        );
        if (stored) {
          return stored;
        }
      }
      throw err;
    }
  }

  private async tryExecuteInOrder(
    event: NightWatchEvent,
    payloadInfo: ReturnType<typeof buildCanonicalPayloadInfo>,
  ): Promise<{ done: true; result: DecideResult } | { done: false; waitMs: number }> {
    return this.prisma.$transaction(
      async (tx) => {
        const session = await sessionRepository.lockForUpdate(tx, event.session_id);
        if (!session) {
          throw new ApiError(400, 'UNKNOWN_SESSION');
        }

        // Check idempotency inside the session row lock
        const stored = await idempotencyManager.checkStoredResponse(
          tx,
          event.session_id,
          event.seq,
          payloadInfo,
        );
        if (stored) {
          return { done: true as const, result: stored };
        }

        // Check permanently skipped / stale seq inside the lock
        const skipped = await tx.skippedSeq.findUnique({
          where: { sessionId_seq: { sessionId: event.session_id, seq: event.seq } },
        });
        if (skipped || event.seq < session.nextSeq) {
          throw new ApiError(409, 'STALE_SEQ');
        }

        const now = new Date();
        const turn = await eventOrderer.evaluateTurnOrExpireGaps(
          tx,
          event.session_id,
          session.nextSeq,
          event.seq,
          session.gapTimeoutMs,
          now,
        );

        if (!turn.ready) {
          if (turn.nextSeq > session.nextSeq) {
            // A lower slot expired and moved nextSeq forward; notify any arrived waiter for that slot!
            await this.notifier.notifyDb(tx, event.session_id);
            this.notifier.notifyLocal(event.session_id);
          }
          return { done: false as const, waitMs: turn.waitMs };
        }

        // Clear any leftover gap waiter for our own seq
        await eventOrderer.clearGapWaiter(tx, event.session_id, event.seq);

        let result: DecideResult;
        if (event.type === 'RULES_UPDATE') {
          result = await sessionManager.handleRulesUpdate(tx, event, payloadInfo);
        } else if (event.type === 'SESSION_END') {
          result = await sessionManager.handleSessionEnd(tx, event, payloadInfo);
        } else {
          const ruleset = await sessionManager.getActiveCompiledRuleset(
            tx,
            session.activeRulesetId,
          );
          const history = await eventRepository.getSessionHistoryBeforeSeq(
            tx,
            event.session_id,
            event.seq,
          );
          const backend = createPrismaLedgerBackend(tx);

          const body = await runDecisionPipeline({
            sessionId: event.session_id,
            event,
            holdCapacityPerHour: session.holdCapacityPerHour,
            ruleset,
            history,
            backend,
          });

          result = { statusCode: 200, body };

          const rec = eventToHistoricalRecord(event);
          await eventRepository.create(tx, {
            sessionId: event.session_id,
            seq: event.seq,
            type: event.type,
            ts: new Date(event.tsMs),
            tsMs: event.tsMs,
            accountId: rec.accountId,
            customerId: rec.customerId,
            cardId: rec.cardId,
            deviceId: rec.deviceId,
            counterpartyAccountId: rec.counterpartyAccountId,
            beneficiaryAccountId: rec.beneficiaryAccountId,
            agentId: rec.agentId,
            amount: rec.amount,
            success: rec.success,
            memo: rec.memo,
            method: rec.method,
            newDeviceId: rec.newDeviceId,
            counterpartyFirstSeen: rec.counterpartyFirstSeen,
            decision: body.decision,
            payload: event,
          });

          await sessionRepository.updateNextSeqAndState(tx, event.session_id, {
            nextSeq: event.seq + 1,
          });
          await idempotencyManager.saveStoredResponse(
            tx,
            event.session_id,
            event.seq,
            payloadInfo,
            result,
          );
        }

        await this.notifier.notifyDb(tx, event.session_id);
        logger.debug({
          event: 'event_processed',
          sessionId: event.session_id,
          seq: event.seq,
          eventType: event.type,
          statusCode: result.statusCode,
        });

        return { done: true as const, result };
      },
      { timeout: 10000 },
    );
  }
}
