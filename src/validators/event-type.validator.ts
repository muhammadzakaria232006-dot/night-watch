import {
  CUSTOMER_AGE_BANDS,
  CUSTOMER_SEGMENTS,
  ENTRY_MODES,
  EVENT_TYPES,
  RAILS,
  VERDICTS,
  type EventType,
} from '../types/events.js';

const EVENT_TYPE_SET = new Set<string>(EVENT_TYPES);
const RAIL_SET = new Set<string>(RAILS);
const ENTRY_MODE_SET = new Set<string>(ENTRY_MODES);
const VERDICT_SET = new Set<string>(VERDICTS);
const SEGMENT_SET = new Set<string>(CUSTOMER_SEGMENTS);
const AGE_BAND_SET = new Set<string>(CUSTOMER_AGE_BANDS);
const RULE_DECISION_SET = new Set<string>(['APPROVE', 'HOLD', 'DECLINE']);
const FRAUD_REASON_SET = new Set<string>([
  'ACCOUNT_TAKEOVER',
  'MULE_ACTIVITY',
  'SOCIAL_ENGINEERING_SCAM',
  'CARD_TESTING',
  'DORMANT_REACTIVATION',
  'NONE',
]);

export function isKnownEventType(value: string): value is EventType {
  return EVENT_TYPE_SET.has(value);
}

export function isValidRail(value: unknown): boolean {
  return typeof value === 'string' && RAIL_SET.has(value);
}

export function isValidEntryMode(value: unknown): boolean {
  return typeof value === 'string' && ENTRY_MODE_SET.has(value);
}

export function isValidVerdict(value: unknown): boolean {
  return typeof value === 'string' && VERDICT_SET.has(value);
}

export function isValidCustomerSegment(value: unknown): boolean {
  return typeof value === 'string' && SEGMENT_SET.has(value);
}

export function isValidCustomerAgeBand(value: unknown): boolean {
  return typeof value === 'string' && AGE_BAND_SET.has(value);
}

export function isValidRuleDecision(value: unknown): boolean {
  return typeof value === 'string' && RULE_DECISION_SET.has(value);
}

export function isValidFraudReason(value: unknown): boolean {
  return typeof value === 'string' && FRAUD_REASON_SET.has(value);
}

export const REQUIRED_FIELDS_BY_TYPE: Record<EventType, readonly string[]> = {
  ANALYST_VERDICT: ['ref_seq', 'verdict'],
  BENEFICIARY_ADD: ['customer', 'beneficiary'],
  BILL_PAY: ['customer', 'account_id', 'amount', 'biller_category'],
  CARD_TXN: ['customer', 'account_id', 'amount', 'card_id', 'merchant', 'entry_mode'],
  DEVICE_CHANGE: ['customer', 'old_device_id', 'new_device_id'],
  LOGIN: ['customer', 'device_id', 'geo', 'success'],
  MFS_CASHOUT: ['customer', 'account_id', 'amount', 'agent_id', 'geo'],
  PASSWORD_RESET: ['customer', 'device_id', 'method'],
  REMITTANCE_IN: ['customer', 'account_id', 'amount', 'source_country'],
  RULES_UPDATE: ['rules'],
  SALARY_CREDIT: ['customer', 'account_id', 'amount', 'source'],
  SESSION_END: [],
  SESSION_START: ['config'],
  SIM_SWAP: ['customer'],
  TRANSFER: ['customer', 'account_id', 'amount', 'rail', 'device_id', 'geo', 'counterparty'],
};
