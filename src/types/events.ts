export const EVENT_TYPES = [
  'ANALYST_VERDICT',
  'BENEFICIARY_ADD',
  'BILL_PAY',
  'CARD_TXN',
  'DEVICE_CHANGE',
  'LOGIN',
  'MFS_CASHOUT',
  'PASSWORD_RESET',
  'REMITTANCE_IN',
  'RULES_UPDATE',
  'SALARY_CREDIT',
  'SESSION_END',
  'SESSION_START',
  'SIM_SWAP',
  'TRANSFER',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export const MONEY_IN_TYPES = new Set<EventType>(['SALARY_CREDIT', 'REMITTANCE_IN']);
export const MONEY_OUT_TYPES = new Set<EventType>(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);

export const RAILS = ['NPSB', 'BEFTN', 'RTGS', 'INTERNAL'] as const;
export type Rail = (typeof RAILS)[number];

export const ENTRY_MODES = ['ONLINE', 'POS'] as const;
export type EntryMode = (typeof ENTRY_MODES)[number];

export const VERDICTS = ['FRAUD', 'LEGIT'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const CUSTOMER_SEGMENTS = [
  'STUDENT',
  'SALARIED',
  'BUSINESS',
  'ELDERLY',
  'EXPAT_FAMILY',
  'GENERAL',
] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];

export const CUSTOMER_AGE_BANDS = ['18-25', '26-35', '36-45', '46-59', '60+'] as const;
export type CustomerAgeBand = (typeof CUSTOMER_AGE_BANDS)[number];

export interface CustomerBlock {
  id: string;
  segment: CustomerSegment;
  age_band: CustomerAgeBand;
  account_age_days: number;
  last_active_days: number;
  avg_monthly_out: bigint;
  home_geo: string;
}

export interface CounterpartyBlock {
  account_id: string;
  bank: string;
  name: string;
  first_seen: string | null;
}

export interface BeneficiaryBlock {
  account_id: string;
  bank: string;
  name: string;
}

export interface MerchantBlock {
  id: string;
  category: string;
  country: string;
}

export interface SessionAccountConfig {
  account_id: string;
  customer_id: string;
  balance: bigint;
}

export interface RawRuleInput {
  id: string;
  priority: number;
  enabled: boolean;
  text: string;
}

export type RuleDecision = 'APPROVE' | 'HOLD' | 'DECLINE';

export type FraudReasonCode =
  | 'ACCOUNT_TAKEOVER'
  | 'MULE_ACTIVITY'
  | 'SOCIAL_ENGINEERING_SCAM'
  | 'CARD_TESTING'
  | 'DORMANT_REACTIVATION'
  | 'NONE';

export interface RawRulesetInput {
  version: string;
  default: {
    decision: RuleDecision;
    reason: FraudReasonCode;
  };
  rules: RawRuleInput[];
}

export interface SessionConfig {
  night_start: string;
  night_end: string;
  hold_capacity_per_hour: number;
  gap_timeout_ms: number;
  accounts: SessionAccountConfig[];
  rules: RawRulesetInput;
}

export interface EventEnvelope {
  session_id: string;
  seq: number;
  type: EventType;
  ts: string;
  received_at: string;
  tsMs: number;
}

export interface SessionStartEvent extends EventEnvelope {
  type: 'SESSION_START';
  config: SessionConfig;
}

export interface SessionEndEvent extends EventEnvelope {
  type: 'SESSION_END';
}

export interface RulesUpdateEvent extends EventEnvelope {
  type: 'RULES_UPDATE';
  rules: RawRulesetInput;
}

export interface AnalystVerdictEvent extends EventEnvelope {
  type: 'ANALYST_VERDICT';
  ref_seq: number;
  verdict: Verdict;
}

export interface BeneficiaryAddEvent extends EventEnvelope {
  type: 'BENEFICIARY_ADD';
  customer: CustomerBlock;
  beneficiary: BeneficiaryBlock;
}

export interface DeviceChangeEvent extends EventEnvelope {
  type: 'DEVICE_CHANGE';
  customer: CustomerBlock;
  old_device_id: string;
  new_device_id: string;
}

export interface LoginEvent extends EventEnvelope {
  type: 'LOGIN';
  customer: CustomerBlock;
  device_id: string;
  geo: string;
  success: boolean;
}

export interface PasswordResetEvent extends EventEnvelope {
  type: 'PASSWORD_RESET';
  customer: CustomerBlock;
  device_id: string;
  method: string;
}

export interface SimSwapEvent extends EventEnvelope {
  type: 'SIM_SWAP';
  customer: CustomerBlock;
}

export interface TransferEvent extends EventEnvelope {
  type: 'TRANSFER';
  customer: CustomerBlock;
  account_id: string;
  amount: bigint;
  rail: Rail;
  device_id: string;
  geo: string;
  counterparty: CounterpartyBlock;
  memo?: string | null;
}

export interface MfsCashoutEvent extends EventEnvelope {
  type: 'MFS_CASHOUT';
  customer: CustomerBlock;
  account_id: string;
  amount: bigint;
  agent_id: string;
  geo: string;
  memo?: string | null;
}

export interface CardTxnEvent extends EventEnvelope {
  type: 'CARD_TXN';
  customer: CustomerBlock;
  account_id: string;
  amount: bigint;
  card_id: string;
  merchant: MerchantBlock;
  entry_mode: EntryMode;
}

export interface BillPayEvent extends EventEnvelope {
  type: 'BILL_PAY';
  customer: CustomerBlock;
  account_id: string;
  amount: bigint;
  biller_category: string;
}

export interface SalaryCreditEvent extends EventEnvelope {
  type: 'SALARY_CREDIT';
  customer: CustomerBlock;
  account_id: string;
  amount: bigint;
  source: string;
}

export interface RemittanceInEvent extends EventEnvelope {
  type: 'REMITTANCE_IN';
  customer: CustomerBlock;
  account_id: string;
  amount: bigint;
  source_country: string;
}

export type NightWatchEvent =
  | SessionStartEvent
  | SessionEndEvent
  | RulesUpdateEvent
  | AnalystVerdictEvent
  | BeneficiaryAddEvent
  | DeviceChangeEvent
  | LoginEvent
  | PasswordResetEvent
  | SimSwapEvent
  | TransferEvent
  | MfsCashoutEvent
  | CardTxnEvent
  | BillPayEvent
  | SalaryCreditEvent
  | RemittanceInEvent;

export type MoneyOutEvent = TransferEvent | MfsCashoutEvent | CardTxnEvent | BillPayEvent;
export type MoneyInEvent = SalaryCreditEvent | RemittanceInEvent;
export type MoneyEvent = MoneyOutEvent | MoneyInEvent;
