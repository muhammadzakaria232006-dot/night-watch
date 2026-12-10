import { resolveFactsForEvent } from '../features/fact-resolver.js';
import { accountManager } from '../ledger/account-manager.js';
import { freezeManager } from '../ledger/freeze-manager.js';
import { holdManager } from '../ledger/hold-manager.js';
import type { LedgerBackend } from '../ledger/ledger-backend.js';
import { transferManager } from '../ledger/transfer-manager.js';
import { verdictManager } from '../ledger/verdict-manager.js';
import { evaluateRuleset } from '../rules/rule-evaluator.js';
import type { DecideSuccessResponse, FreezeAction, ReasonCode } from '../types/decisions.js';
import {
  MONEY_IN_TYPES,
  MONEY_OUT_TYPES,
  type MoneyEvent,
  type MoneyInEvent,
  type MoneyOutEvent,
  type NightWatchEvent,
} from '../types/events.js';
import type { FactScalar, HistoricalEventRecord } from '../types/features.js';
import type { CompiledRuleset } from '../types/rules.js';
import { normalizeWholeNumber } from '../utils/json.js';

export interface DecisionPipelineContext {
  sessionId: string;
  event: NightWatchEvent;
  holdCapacityPerHour: number;
  ruleset: CompiledRuleset;
  history: HistoricalEventRecord[];
  backend: LedgerBackend;
}

function formatFactsSummary(facts: Record<string, FactScalar>): string {
  const entries = Object.entries(facts);
  if (entries.length === 0) return 'none';
  return entries.map(([k, v]) => `${k}=${v === null ? 'null' : String(v)}`).join(', ');
}

export async function runDecisionPipeline(
  ctx: DecisionPipelineContext,
): Promise<DecideSuccessResponse> {
  const { sessionId, event, holdCapacityPerHour, ruleset, history, backend } = ctx;

  // Non-money events skip the 7-step money pipeline
  if (!MONEY_IN_TYPES.has(event.type) && !MONEY_OUT_TYPES.has(event.type)) {
    if (event.type === 'ANALYST_VERDICT') {
      await verdictManager.applyAnalystVerdict(backend, sessionId, event);
    }
    return {
      decision: 'ACK',
      reason_codes: ['NONE'],
      matched_rules: [],
      actions: [],
    };
  }

  const moneyEvent = event as MoneyEvent;
  const accounts = await accountManager.loadAndValidateMoneyAccounts(backend, sessionId, moneyEvent);

  // Step 1: Money coming in (always credited, even if account is frozen; no fraud rules)
  if (MONEY_IN_TYPES.has(event.type)) {
    const moneyInEvent = event as MoneyInEvent;
    const balanceAfter = await transferManager.applyMoneyIn(
      backend,
      accounts,
      sessionId,
      moneyInEvent,
    );
    return {
      decision: 'APPROVE',
      reason_codes: ['NONE'],
      matched_rules: [],
      actions: [],
      balance_after: normalizeWholeNumber(balanceAfter),
      explanation: `APPROVE incoming ${moneyInEvent.type} of ${moneyInEvent.amount.toString()} Taka.`,
    };
  }

  const moneyOutEvent = event as MoneyOutEvent;
  const sourceAccount = accounts.get(moneyOutEvent.account_id)!;

  // Step 2: Frozen account check
  if (sourceAccount.frozen) {
    return {
      decision: 'DECLINE',
      reason_codes: ['ACCOUNT_FROZEN'],
      matched_rules: [],
      actions: [],
      balance_after: normalizeWholeNumber(sourceAccount.balance),
      explanation: `DECLINE because account ${moneyOutEvent.account_id} is frozen (ACCOUNT_FROZEN).`,
    };
  }

  // Step 3: Available balance check
  if (sourceAccount.balance < moneyOutEvent.amount) {
    return {
      decision: 'DECLINE',
      reason_codes: ['INSUFFICIENT_FUNDS'],
      matched_rules: [],
      actions: [],
      balance_after: normalizeWholeNumber(sourceAccount.balance),
      explanation: `DECLINE because available balance ${sourceAccount.balance.toString()} is less than amount ${moneyOutEvent.amount.toString()} (INSUFFICIENT_FUNDS).`,
    };
  }

  // Step 4: Rule engine
  const confirmedFraudPayees = await backend.getConfirmedFraudPayees(sessionId);
  const { factMap, responseFacts } = resolveFactsForEvent({
    event: moneyOutEvent,
    accountBalanceBefore: sourceAccount.balance,
    history,
    confirmedFraudPayees,
    enabledFactKeys: ruleset.enabledFactKeys,
  });

  const evalResult = evaluateRuleset(ruleset, factMap);
  let decision = evalResult.decision;
  let reasonCodes: ReasonCode[] = [...evalResult.reason_codes];
  const matchedRules = [...evalResult.matched_rules];

  // Step 5: Hold capacity check
  if (decision === 'HOLD') {
    const hasCapacity = await holdManager.hasHourlyCapacity(
      backend,
      sessionId,
      moneyOutEvent.tsMs,
      holdCapacityPerHour,
    );
    if (!hasCapacity) {
      decision = 'APPROVE';
      reasonCodes = ['HOLD_CAPACITY_EXCEEDED'];
    }
  }

  // Step 6: Freeze check
  const actions: FreezeAction[] = [];
  if (decision === 'DECLINE' && evalResult.freeze) {
    await freezeManager.freezeAccount(
      backend,
      accounts,
      sessionId,
      moneyOutEvent.account_id,
      moneyOutEvent.seq,
    );
    actions.push({ type: 'FREEZE', account_id: moneyOutEvent.account_id });
  }

  // Step 7: Apply financial effect
  let balanceAfter: bigint;
  if (decision === 'APPROVE') {
    balanceAfter = await transferManager.applyApprovedMoneyOut(
      backend,
      accounts,
      sessionId,
      moneyOutEvent,
    );
  } else if (decision === 'HOLD') {
    balanceAfter = await holdManager.reserveHold(backend, accounts, {
      sessionId,
      eventSeq: moneyOutEvent.seq,
      eventTsMs: moneyOutEvent.tsMs,
      accountId: moneyOutEvent.account_id,
      amount: moneyOutEvent.amount,
      counterpartyAccountId:
        moneyOutEvent.type === 'TRANSFER' ? moneyOutEvent.counterparty.account_id : null,
      isInternal: moneyOutEvent.type === 'TRANSFER' && moneyOutEvent.rail === 'INTERNAL',
    });
  } else {
    balanceAfter = sourceAccount.balance;
  }

  const ruleLabel = matchedRules.length > 0 ? matchedRules.join(', ') : 'default';
  const explanation = `${decision} by ${ruleLabel} (${reasonCodes.join(', ')}); facts: ${formatFactsSummary(responseFacts)}.`;

  return {
    decision,
    reason_codes: reasonCodes,
    matched_rules: matchedRules,
    actions,
    balance_after: normalizeWholeNumber(balanceAfter),
    facts: responseFacts,
    explanation,
  };
}
