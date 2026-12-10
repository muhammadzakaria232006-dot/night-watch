import type { RawRulesetInput } from '../types/events.js';
import type { CompiledRule, CompiledRuleset } from '../types/rules.js';
import { parseJsonWithBigInt, stringifyJsonWithBigInt } from '../utils/json.js';
import type { DbClient } from './db-types.js';

export const rulesetRepository = {
  async create(
    db: DbClient,
    params: {
      sessionId: string;
      seq: number;
      rawRuleset: RawRulesetInput;
      compiledRuleset: CompiledRuleset;
    },
  ): Promise<string> {
    const created = await db.ruleset.create({
      data: {
        sessionId: params.sessionId,
        seq: params.seq,
        version: params.rawRuleset.version,
        defaultDecision: params.rawRuleset.default.decision,
        defaultReason: params.rawRuleset.default.reason,
        rawJson: stringifyJsonWithBigInt(params.rawRuleset),
        compiledJson: stringifyJsonWithBigInt(params.compiledRuleset.rules),
        referencedFacts: params.compiledRuleset.enabledFactKeys,
      },
    });
    return created.id;
  },

  async findCompiledById(db: DbClient, id: string): Promise<CompiledRuleset | null> {
    const row = await db.ruleset.findUnique({ where: { id } });
    if (!row) return null;
    const rules = parseJsonWithBigInt(row.compiledJson) as CompiledRule[];
    return {
      version: row.version,
      default: {
        decision: row.defaultDecision as CompiledRuleset['default']['decision'],
        reason: row.defaultReason as CompiledRuleset['default']['reason'],
      },
      rules,
      enabledFactKeys: row.referencedFacts,
    };
  },
};
