import type { FraudReasonCode, RuleDecision } from '../types/events.js';
import type { CompiledRuleset } from '../types/rules.js';
import { compareCodePoints } from '../utils/json.js';
import { evaluateCondition, type FactMap } from './condition-evaluator.js';

export interface RuleEvaluationResult {
  decision: RuleDecision;
  reason_codes: FraudReasonCode[];
  matched_rules: string[];
  freeze: boolean;
}

const DECISION_SEVERITY: Record<RuleDecision, number> = {
  APPROVE: 1,
  HOLD: 2,
  DECLINE: 3,
};

export function evaluateRuleset(
  ruleset: CompiledRuleset,
  facts: FactMap,
): RuleEvaluationResult {
  const enabledRules = ruleset.rules
    .filter((r) => r.enabled)
    .sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }
      return compareCodePoints(a.id, b.id);
    });

  const matchedRules: string[] = [];
  let winningDecision: RuleDecision | null = null;
  const nonNoneReasons: FraudReasonCode[] = [];
  const seenReasons = new Set<FraudReasonCode>();
  let anyMatchedDeclineFreeze = false;

  for (const rule of enabledRules) {
    if (!evaluateCondition(rule.when, facts)) {
      continue;
    }

    matchedRules.push(rule.id);

    if (
      winningDecision === null ||
      DECISION_SEVERITY[rule.then.decision] > DECISION_SEVERITY[winningDecision]
    ) {
      winningDecision = rule.then.decision;
    }

    if (rule.then.reason !== 'NONE' && !seenReasons.has(rule.then.reason)) {
      seenReasons.add(rule.then.reason);
      nonNoneReasons.push(rule.then.reason);
    }

    if (rule.then.decision === 'DECLINE' && rule.then.freeze) {
      anyMatchedDeclineFreeze = true;
    }

    if (rule.stop) {
      break;
    }
  }

  if (matchedRules.length === 0) {
    return {
      decision: ruleset.default.decision,
      reason_codes: [ruleset.default.reason],
      matched_rules: [],
      freeze: false,
    };
  }

  return {
    decision: winningDecision!,
    reason_codes: nonNoneReasons.length > 0 ? nonNoneReasons : ['NONE'],
    matched_rules: matchedRules,
    freeze: winningDecision === 'DECLINE' && anyMatchedDeclineFreeze,
  };
}
