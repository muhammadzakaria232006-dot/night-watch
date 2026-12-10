import type { FraudReasonCode, RuleDecision } from './events.js';
import type { FactScalar } from './features.js';

export type ResponseDecision = RuleDecision | 'ACK';

export type SystemReasonCode =
  | 'ACCOUNT_FROZEN'
  | 'INSUFFICIENT_FUNDS'
  | 'HOLD_CAPACITY_EXCEEDED';

export type ReasonCode = FraudReasonCode | SystemReasonCode;

export interface FreezeAction {
  type: 'FREEZE';
  account_id: string;
}

export interface DecideSuccessResponse {
  decision: ResponseDecision;
  reason_codes: ReasonCode[];
  matched_rules: string[];
  actions: FreezeAction[];
  balance_after?: number | bigint;
  facts?: Record<string, FactScalar>;
  explanation?: string;
}

export interface DecideResult {
  statusCode: number;
  body: DecideSuccessResponse | { error: string };
}
