import { accountRepository } from '../repositories/account.repository.js';
import type { DbClient } from '../repositories/db-types.js';
import { eventRepository } from '../repositories/event.repository.js';
import { rulesetRepository } from '../repositories/ruleset.repository.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { compileRuleset } from '../rules/rule-compiler.js';
import type { DecideResult } from '../types/decisions.js';
import type {
  RawRulesetInput,
  RulesUpdateEvent,
  SessionEndEvent,
  SessionStartEvent,
} from '../types/events.js';
import type { CompiledRuleset } from '../types/rules.js';
import { parseDhakaTimestampMs } from '../utils/date-time.js';
import { RuleCompilationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import {
  idempotencyManager,
  type CanonicalPayloadInfo,
} from './idempotency-manager.js';

const ACK_RESPONSE: DecideResult = {
  statusCode: 200,
  body: {
    decision: 'ACK',
    reason_codes: ['NONE'],
    matched_rules: [],
    actions: [],
  },
};

const COMPILATION_FAILED_RESPONSE: DecideResult = {
  statusCode: 422,
  body: { error: 'COMPILATION_FAILED' },
};

export class CompiledRulesetCache {
  private readonly cache = new Map<string, CompiledRuleset>();

  get(rulesetId: string): CompiledRuleset | undefined {
    return this.cache.get(rulesetId);
  }

  set(rulesetId: string, compiled: CompiledRuleset): void {
    // Keep cache bounded across many nights
    if (this.cache.size >= 2000) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(rulesetId, compiled);
  }

  clear(): void {
    this.cache.clear();
  }
}

export const sharedRulesetCache = new CompiledRulesetCache();

function buildEmptyCompiledRuleset(rawRuleset: RawRulesetInput): CompiledRuleset {
  return {
    version: rawRuleset.version,
    default: {
      decision: rawRuleset.default.decision,
      reason: rawRuleset.default.reason,
    },
    rules: [],
    enabledFactKeys: [],
  };
}

export const sessionManager = {
  async handleSessionStart(
    tx: DbClient,
    event: SessionStartEvent,
    payloadInfo: CanonicalPayloadInfo,
  ): Promise<DecideResult> {
    const existing = await sessionRepository.lockForUpdate(tx, event.session_id);
    if (existing) {
      const replayed = await idempotencyManager.checkStoredResponse(
        tx,
        event.session_id,
        event.seq,
        payloadInfo,
      );
      if (replayed) {
        return replayed;
      }
    }

    const nightStartMs = parseDhakaTimestampMs(event.config.night_start)!;
    const nightEndMs = parseDhakaTimestampMs(event.config.night_end)!;

    await sessionRepository.create(tx, {
      id: event.session_id,
      nightStart: new Date(nightStartMs),
      nightEnd: new Date(nightEndMs),
      holdCapacityPerHour: event.config.hold_capacity_per_hour,
      gapTimeoutMs: event.config.gap_timeout_ms,
      nextSeq: 2,
    });

    await accountRepository.createMany(
      tx,
      event.config.accounts.map((acc) => ({
        sessionId: event.session_id,
        accountId: acc.account_id,
        customerId: acc.customer_id,
        balance: acc.balance,
        openingBalance: acc.balance,
      })),
    );

    let compiled: CompiledRuleset;
    let compilationFailed = false;
    try {
      compiled = compileRuleset(event.config.rules);
    } catch (err) {
      compilationFailed = true;
      logger.error({
        event: 'compilation_failed',
        sessionId: event.session_id,
        seq: event.seq,
        rulesetVersion: event.config.rules.version,
        error: err instanceof RuleCompilationError ? err.message : String(err),
      });
      // Rule Language §1.8: After failed SESSION_START, night exists with config/accounts and no rules (default applies).
      compiled = buildEmptyCompiledRuleset(event.config.rules);
    }

    const rulesetId = await rulesetRepository.create(tx, {
      sessionId: event.session_id,
      seq: event.seq,
      rawRuleset: event.config.rules,
      compiledRuleset: compiled,
    });

    sharedRulesetCache.set(rulesetId, compiled);

    await sessionRepository.updateNextSeqAndState(tx, event.session_id, {
      activeRulesetId: rulesetId,
      nextSeq: 2,
    });

    await eventRepository.create(tx, {
      sessionId: event.session_id,
      seq: event.seq,
      type: event.type,
      ts: new Date(event.tsMs),
      tsMs: event.tsMs,
      accountId: null,
      customerId: null,
      cardId: null,
      deviceId: null,
      counterpartyAccountId: null,
      beneficiaryAccountId: null,
      agentId: null,
      amount: null,
      success: null,
      memo: null,
      method: null,
      newDeviceId: null,
      counterpartyFirstSeen: null,
      decision: 'ACK',
      payload: event,
    });

    const result = compilationFailed ? COMPILATION_FAILED_RESPONSE : ACK_RESPONSE;
    await idempotencyManager.saveStoredResponse(
      tx,
      event.session_id,
      event.seq,
      payloadInfo,
      result,
    );
    return result;
  },

  async handleRulesUpdate(
    tx: DbClient,
    event: RulesUpdateEvent,
    payloadInfo: CanonicalPayloadInfo,
  ): Promise<DecideResult> {
    let compiled: CompiledRuleset;
    try {
      compiled = compileRuleset(event.rules);
    } catch (err) {
      logger.error({
        event: 'compilation_failed',
        sessionId: event.session_id,
        seq: event.seq,
        rulesetVersion: event.rules.version,
        error: err instanceof RuleCompilationError ? err.message : String(err),
      });
      // Rule Language §1.8: Previous ruleset stays in force; seq takes its turn; duplicate returns 422.
      await sessionRepository.updateNextSeqAndState(tx, event.session_id, {
        nextSeq: event.seq + 1,
      });
      await idempotencyManager.saveStoredResponse(
        tx,
        event.session_id,
        event.seq,
        payloadInfo,
        COMPILATION_FAILED_RESPONSE,
      );
      return COMPILATION_FAILED_RESPONSE;
    }

    const rulesetId = await rulesetRepository.create(tx, {
      sessionId: event.session_id,
      seq: event.seq,
      rawRuleset: event.rules,
      compiledRuleset: compiled,
    });
    sharedRulesetCache.set(rulesetId, compiled);

    await sessionRepository.updateNextSeqAndState(tx, event.session_id, {
      activeRulesetId: rulesetId,
      nextSeq: event.seq + 1,
    });

    await eventRepository.create(tx, {
      sessionId: event.session_id,
      seq: event.seq,
      type: event.type,
      ts: new Date(event.tsMs),
      tsMs: event.tsMs,
      accountId: null,
      customerId: null,
      cardId: null,
      deviceId: null,
      counterpartyAccountId: null,
      beneficiaryAccountId: null,
      agentId: null,
      amount: null,
      success: null,
      memo: null,
      method: null,
      newDeviceId: null,
      counterpartyFirstSeen: null,
      decision: 'ACK',
      payload: event,
    });

    await idempotencyManager.saveStoredResponse(
      tx,
      event.session_id,
      event.seq,
      payloadInfo,
      ACK_RESPONSE,
    );
    return ACK_RESPONSE;
  },

  async handleSessionEnd(
    tx: DbClient,
    event: SessionEndEvent,
    payloadInfo: CanonicalPayloadInfo,
  ): Promise<DecideResult> {
    await sessionRepository.updateNextSeqAndState(tx, event.session_id, {
      ended: true,
      nextSeq: event.seq + 1,
    });

    await eventRepository.create(tx, {
      sessionId: event.session_id,
      seq: event.seq,
      type: event.type,
      ts: new Date(event.tsMs),
      tsMs: event.tsMs,
      accountId: null,
      customerId: null,
      cardId: null,
      deviceId: null,
      counterpartyAccountId: null,
      beneficiaryAccountId: null,
      agentId: null,
      amount: null,
      success: null,
      memo: null,
      method: null,
      newDeviceId: null,
      counterpartyFirstSeen: null,
      decision: 'ACK',
      payload: event,
    });

    await idempotencyManager.saveStoredResponse(
      tx,
      event.session_id,
      event.seq,
      payloadInfo,
      ACK_RESPONSE,
    );
    return ACK_RESPONSE;
  },

  async getActiveCompiledRuleset(
    tx: DbClient,
    activeRulesetId: string | null,
  ): Promise<CompiledRuleset> {
    if (activeRulesetId) {
      const cached = sharedRulesetCache.get(activeRulesetId);
      if (cached) {
        return cached;
      }
      const loaded = await rulesetRepository.findCompiledById(tx, activeRulesetId);
      if (loaded) {
        sharedRulesetCache.set(activeRulesetId, loaded);
        return loaded;
      }
    }
    return {
      version: 'EMPTY',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [],
      enabledFactKeys: [],
    };
  },
};
