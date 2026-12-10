import type { RawRulesetInput } from '../types/events.js';
import type { CompiledRule, CompiledRuleset, ConditionNode } from '../types/rules.js';
import { RuleCompilationError } from '../utils/errors.js';
import { compareCodePoints } from '../utils/json.js';
import { isOutputFactKeyword } from './keyword-registry.js';
import { parseEnglishRuleText } from './rule-parser.js';

function collectOutputFacts(node: ConditionNode, target: Set<string>): void {
  if ('fact' in node) {
    if (isOutputFactKeyword(node.fact)) {
      target.add(node.fact);
    }
    return;
  }
  if ('all' in node) {
    for (const child of node.all) collectOutputFacts(child, target);
    return;
  }
  if ('any' in node) {
    for (const child of node.any) collectOutputFacts(child, target);
    return;
  }
  if ('not' in node) {
    collectOutputFacts(node.not, target);
  }
}

export function extractEnabledFactKeys(rules: CompiledRule[]): string[] {
  const factSet = new Set<string>();
  for (const rule of rules) {
    if (rule.enabled) {
      collectOutputFacts(rule.when, factSet);
    }
  }
  return [...factSet];
}

export function compileRuleset(rawRuleset: RawRulesetInput): CompiledRuleset {
  const compiledRules: CompiledRule[] = [];

  for (const rawRule of rawRuleset.rules) {
    try {
      const parsed = parseEnglishRuleText(rawRule.text);
      compiledRules.push({
        id: rawRule.id,
        priority: rawRule.priority,
        enabled: rawRule.enabled,
        when: parsed.when,
        then: parsed.then,
        stop: parsed.stop,
      });
    } catch (err) {
      if (err instanceof RuleCompilationError) {
        throw new RuleCompilationError(`Rule ${rawRule.id}: ${err.message}`, rawRule.id);
      }
      throw new RuleCompilationError(
        `Rule ${rawRule.id}: ${err instanceof Error ? err.message : String(err)}`,
        rawRule.id,
      );
    }
  }

  compiledRules.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return compareCodePoints(a.id, b.id);
  });

  return {
    version: rawRuleset.version,
    default: {
      decision: rawRuleset.default.decision,
      reason: rawRuleset.default.reason,
    },
    rules: compiledRules,
    enabledFactKeys: extractEnabledFactKeys(compiledRules),
  };
}
