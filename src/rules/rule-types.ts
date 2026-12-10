import type { EventType, FraudReasonCode, RuleDecision } from '../types/events.js';
import type { CompiledRule, ConditionNode, RuleOperator, RuleValue } from '../types/rules.js';

export type { CompiledRule, ConditionNode, RuleOperator, RuleValue };

export interface ParsedRuleOutcome {
  decision: RuleDecision;
  reason: FraudReasonCode;
  freeze: boolean;
  stop: boolean;
}

export type TokenKind =
  | 'WORD'
  | 'NUMBER'
  | 'STRING'
  | 'COMMA'
  | 'SEMICOLON'
  | 'COLON'
  | 'PERIOD'
  | 'LPAREN'
  | 'RPAREN';

export interface Token {
  kind: TokenKind;
  raw: string;
  lower: string;
  start: number;
  end: number;
}

export interface FeaturePatternKey {
  metric: 'count' | 'sum' | 'max' | 'distinct' | 'latest' | 'mins_since';
  eventTypes: EventType[];
  groupingKey: string;
  windowMinutes: number | null;
  includeCurrent: boolean;
  filter?: string;
  targetField?: string;
}
