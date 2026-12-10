import { describe, expect, it } from 'vitest';
import { evaluateCondition, type FactMap } from '../../rules/condition-evaluator.js';
import { evaluateRuleset } from '../../rules/rule-evaluator.js';
import type { CompiledRuleset } from '../../types/rules.js';

describe('condition and rule evaluator', () => {
  it('enforces strict types, missing/null semantics, neq/not_in false on missing, and not inversion', () => {
    const facts: FactMap = new Map([
      ['counterparty.is_new', true],
      ['event.amount', 50000],
      ['event.memo', ''],
      ['event.merchant.country', null],
      ['big_num', 9007199254740999n],
    ]);

    // Boolean is never a number
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'eq', value: 1 }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'neq', value: 1 }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'gt', value: 0 }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'counterparty.is_new', op: 'eq', value: true }, facts)).toBe(true);

    // Missing / null fact semantics
    expect(evaluateCondition({ fact: 'event.merchant.country', op: 'is_missing', value: null }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.merchant.country', op: 'neq', value: 'BD' }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'event.merchant.country', op: 'not_in', value: [] }, facts)).toBe(false);
    expect(
      evaluateCondition({ not: { fact: 'event.merchant.country', op: 'eq', value: 'BD' } }, facts),
    ).toBe(true);

    // Empty string "" is present
    expect(evaluateCondition({ fact: 'event.memo', op: 'is_missing', value: null }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'event.memo', op: 'not_in', value: [] }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'event.memo', op: 'contains_any', value: [''] }, facts)).toBe(true);

    // >53-bit BigInt comparison
    expect(evaluateCondition({ fact: 'big_num', op: 'gt', value: 9007199254740995n }, facts)).toBe(true);
    expect(evaluateCondition({ fact: 'big_num', op: 'eq', value: 9007199254740999n }, facts)).toBe(true);
  });

  it('performs Unicode NFC + lowercase contains_any and case-sensitive eq', () => {
    // Decomposed 'é' (e + combining acute) vs precomposed 'é' (U+00E9)
    const decomposed = 'Cafe\u0301 Urgent';
    const precomposed = 'caf\u00e9';
    const facts: FactMap = new Map([['event.memo', decomposed]]);

    expect(evaluateCondition({ fact: 'event.memo', op: 'contains_any', value: [precomposed] }, facts)).toBe(
      true,
    );
    expect(evaluateCondition({ fact: 'event.memo', op: 'contains_any', value: [] }, facts)).toBe(false);
    expect(evaluateCondition({ fact: 'event.memo', op: 'eq', value: 'cafe\u0301 urgent' }, facts)).toBe(
      false,
    );
    expect(evaluateCondition({ fact: 'event.memo', op: 'eq', value: decomposed }, facts)).toBe(true);
  });

  it('sorts enabled rules by priority ascending and Unicode code-point id tie-breaker, respects stop and default', () => {
    const ruleset: CompiledRuleset = {
      version: 'R-TEST',
      default: { decision: 'APPROVE', reason: 'NONE' },
      enabledFactKeys: [],
      rules: [
        {
          id: 'R-2',
          priority: 10,
          enabled: true,
          when: { all: [] },
          then: { decision: 'HOLD', reason: 'MULE_ACTIVITY', freeze: false },
          stop: false,
        },
        {
          id: 'R-10',
          priority: 10,
          enabled: true,
          when: { all: [] },
          then: { decision: 'HOLD', reason: 'ACCOUNT_TAKEOVER', freeze: false },
          stop: false,
        },
        {
          id: 'R-DISABLED',
          priority: 1,
          enabled: false,
          when: { all: [] },
          then: { decision: 'DECLINE', reason: 'CARD_TESTING', freeze: true },
          stop: true,
        },
        {
          id: 'R-STOP',
          priority: 20,
          enabled: true,
          when: { all: [] },
          then: { decision: 'DECLINE', reason: 'CARD_TESTING', freeze: true },
          stop: true,
        },
        {
          id: 'R-AFTER-STOP',
          priority: 30,
          enabled: true,
          when: { all: [] },
          then: { decision: 'DECLINE', reason: 'DORMANT_REACTIVATION', freeze: false },
          stop: false,
        },
      ],
    };

    const result = evaluateRuleset(ruleset, new Map());
    // Code point order: 'R-10' < 'R-2'
    expect(result.matched_rules).toEqual(['R-10', 'R-2', 'R-STOP']);
    expect(result.decision).toBe('DECLINE');
    expect(result.reason_codes).toEqual(['ACCOUNT_TAKEOVER', 'MULE_ACTIVITY', 'CARD_TESTING']);
    expect(result.freeze).toBe(true);
  });
});
