import type { FactScalar } from '../types/features.js';
import type { ConditionNode, RuleValue } from '../types/rules.js';
import { isWholeNumber, toBigInt } from '../utils/json.js';

export type FactMap = Map<string, FactScalar>;

function isScalarPresent(val: FactScalar | undefined): val is string | number | bigint | boolean {
  return val !== undefined && val !== null;
}

function getJsonKind(val: unknown): 'string' | 'number' | 'boolean' | 'other' {
  if (typeof val === 'string') return 'string';
  if (typeof val === 'boolean') return 'boolean';
  if (isWholeNumber(val)) return 'number';
  return 'other';
}

function strictScalarEquals(a: unknown, b: unknown): boolean {
  const kindA = getJsonKind(a);
  const kindB = getJsonKind(b);
  if (kindA === 'other' || kindA !== kindB) {
    return false;
  }
  if (kindA === 'number') {
    return toBigInt(a as number | bigint) === toBigInt(b as number | bigint);
  }
  return a === b;
}

function evaluateLeaf(
  fact: string,
  op: string,
  value: RuleValue,
  facts: FactMap,
): boolean {
  const factVal = facts.get(fact);

  if (op === 'is_missing') {
    return factVal === undefined || factVal === null;
  }

  // Every other operator returns false when fact is missing or null
  if (!isScalarPresent(factVal)) {
    return false;
  }

  switch (op) {
    case 'eq': {
      return strictScalarEquals(factVal, value);
    }
    case 'neq': {
      // Must be the same JSON type; type mismatch yields false even for neq
      if (getJsonKind(factVal) !== getJsonKind(value) || getJsonKind(factVal) === 'other') {
        return false;
      }
      return !strictScalarEquals(factVal, value);
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (!isWholeNumber(factVal) || !isWholeNumber(value)) {
        return false;
      }
      const left = toBigInt(factVal);
      const right = toBigInt(value);
      if (op === 'gt') return left > right;
      if (op === 'gte') return left >= right;
      if (op === 'lt') return left < right;
      return left <= right;
    }
    case 'in': {
      if (!Array.isArray(value)) {
        return false;
      }
      return value.some((item) => strictScalarEquals(factVal, item));
    }
    case 'not_in': {
      if (!Array.isArray(value)) {
        return false;
      }
      return !value.some((item) => strictScalarEquals(factVal, item));
    }
    case 'contains_any': {
      if (typeof factVal !== 'string' || !Array.isArray(value)) {
        return false;
      }
      const normalizedFact = factVal.normalize('NFC').toLowerCase();
      return value.some(
        (item) =>
          typeof item === 'string' &&
          normalizedFact.includes(item.normalize('NFC').toLowerCase()),
      );
    }
    default:
      return false;
  }
}

export function evaluateCondition(node: ConditionNode, facts: FactMap): boolean {
  if ('fact' in node) {
    return evaluateLeaf(node.fact, node.op, node.value, facts);
  }
  if ('all' in node) {
    return node.all.every((child) => evaluateCondition(child, facts));
  }
  if ('any' in node) {
    return node.any.some((child) => evaluateCondition(child, facts));
  }
  if ('not' in node) {
    return !evaluateCondition(node.not, facts);
  }
  return false;
}
