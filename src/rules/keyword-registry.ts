import type { EventType, FraudReasonCode, RuleDecision } from '../types/events.js';

export const DECISION_PHRASES: Array<{ phrase: string[]; decision: RuleDecision }> = [
  { phrase: ['approve', 'it'], decision: 'APPROVE' },
  { phrase: ['approve', 'the', 'transaction'], decision: 'APPROVE' },
  { phrase: ['approve', 'the', 'event'], decision: 'APPROVE' },
  { phrase: ['approve', 'this'], decision: 'APPROVE' },
  { phrase: ['hold', 'it'], decision: 'HOLD' },
  { phrase: ['hold', 'the', 'transaction'], decision: 'HOLD' },
  { phrase: ['hold', 'the', 'event'], decision: 'HOLD' },
  { phrase: ['hold', 'this'], decision: 'HOLD' },
  { phrase: ['decline', 'it'], decision: 'DECLINE' },
  { phrase: ['decline', 'the', 'transaction'], decision: 'DECLINE' },
  { phrase: ['decline', 'the', 'event'], decision: 'DECLINE' },
  { phrase: ['decline', 'this'], decision: 'DECLINE' },
];

export const REASON_PHRASES: Array<{ phrase: string[]; reason: FraudReasonCode }> = [
  { phrase: ['as', 'an', 'account', 'takeover'], reason: 'ACCOUNT_TAKEOVER' },
  { phrase: ['as', 'account', 'takeover'], reason: 'ACCOUNT_TAKEOVER' },
  { phrase: ['as', 'mule', 'activity'], reason: 'MULE_ACTIVITY' },
  { phrase: ['as', 'a', 'mule', 'activity'], reason: 'MULE_ACTIVITY' },
  { phrase: ['as', 'a', 'social', 'engineering', 'scam'], reason: 'SOCIAL_ENGINEERING_SCAM' },
  { phrase: ['as', 'social', 'engineering', 'scam'], reason: 'SOCIAL_ENGINEERING_SCAM' },
  { phrase: ['as', 'card', 'testing'], reason: 'CARD_TESTING' },
  { phrase: ['as', 'a', 'card', 'testing'], reason: 'CARD_TESTING' },
  { phrase: ['as', 'a', 'dormant', 'reactivation'], reason: 'DORMANT_REACTIVATION' },
  { phrase: ['as', 'dormant', 'reactivation'], reason: 'DORMANT_REACTIVATION' },
  { phrase: ['with', 'no', 'fraud', 'reason'], reason: 'NONE' },
];

export const EVENT_TYPE_PLAIN_NAMES: Record<string, EventType> = {
  'login': 'LOGIN',
  'log in': 'LOGIN',
  'device change': 'DEVICE_CHANGE',
  'sim swap': 'SIM_SWAP',
  'password reset': 'PASSWORD_RESET',
  'beneficiary add': 'BENEFICIARY_ADD',
  'beneficiary addition': 'BENEFICIARY_ADD',
  'transfer': 'TRANSFER',
  'mfs cash-out': 'MFS_CASHOUT',
  'mfs cashout': 'MFS_CASHOUT',
  'mfs cash out': 'MFS_CASHOUT',
  'card payment': 'CARD_TXN',
  'card transaction': 'CARD_TXN',
  'bill payment': 'BILL_PAY',
  'salary credit': 'SALARY_CREDIT',
  'incoming remittance': 'REMITTANCE_IN',
  'remittance': 'REMITTANCE_IN',
  'analyst verdict': 'ANALYST_VERDICT',
};

export const ENUM_WORD_VALUES: Record<string, { fact: string; value: string }> = {
  // Rails
  'npsb': { fact: 'event.rail', value: 'NPSB' },
  'beftn': { fact: 'event.rail', value: 'BEFTN' },
  'rtgs': { fact: 'event.rail', value: 'RTGS' },
  'internal': { fact: 'event.rail', value: 'INTERNAL' },

  // Segments
  'student': { fact: 'event.customer.segment', value: 'STUDENT' },
  'students': { fact: 'event.customer.segment', value: 'STUDENT' },
  'salaried': { fact: 'event.customer.segment', value: 'SALARIED' },
  'business': { fact: 'event.customer.segment', value: 'BUSINESS' },
  'elderly': { fact: 'event.customer.segment', value: 'ELDERLY' },
  'expat family': { fact: 'event.customer.segment', value: 'EXPAT_FAMILY' },
  'expat_family': { fact: 'event.customer.segment', value: 'EXPAT_FAMILY' },
  'general': { fact: 'event.customer.segment', value: 'GENERAL' },

  // Age bands
  '18-25': { fact: 'event.customer.age_band', value: '18-25' },
  '18 to 25': { fact: 'event.customer.age_band', value: '18-25' },
  '26-35': { fact: 'event.customer.age_band', value: '26-35' },
  '26 to 35': { fact: 'event.customer.age_band', value: '26-35' },
  '36-45': { fact: 'event.customer.age_band', value: '36-45' },
  '36 to 45': { fact: 'event.customer.age_band', value: '36-45' },
  '46-59': { fact: 'event.customer.age_band', value: '46-59' },
  '46 to 59': { fact: 'event.customer.age_band', value: '46-59' },
  '60+': { fact: 'event.customer.age_band', value: '60+' },
  '60 or more': { fact: 'event.customer.age_band', value: '60+' },
  '60 or older': { fact: 'event.customer.age_band', value: '60+' },

  // Entry modes
  'online': { fact: 'event.entry_mode', value: 'ONLINE' },
  'pos': { fact: 'event.entry_mode', value: 'POS' },
  'point of sale': { fact: 'event.entry_mode', value: 'POS' },

  // Verdicts
  'fraud': { fact: 'event.verdict', value: 'FRAUD' },
  'legit': { fact: 'event.verdict', value: 'LEGIT' },
};

export const BUILTIN_FACT_KEYWORDS = new Set<string>([
  'account.balance',
  'txn.hour',
  'txn.geo_is_home',
  'txn.amount_pct_of_monthly_avg',
  'counterparty.is_new',
  'counterparty.first_seen_days',
  'counterparty.confirmed_fraud',
  'counterparty.mins_since_beneficiary_add',
]);

export const ALL_FEATURE_KEYWORDS = new Set<string>([
  'f.agents_90m',
  'f.bills_20m',
  'f.card_30m',
  'f.card_cnt_5m',
  'f.card_count_10m',
  'f.card_max_120m',
  'f.card_max_30m',
  'f.card_txn_15m',
  'f.cash_count_60m',
  'f.cash_max_45m',
  'f.cashouts_10m',
  'f.cp_senders_30m',
  'f.cust_amt_60m',
  'f.dev_big_60m',
  'f.dev_fail_30m',
  'f.dev_people_60m',
  'f.devices_60m',
  'f.failed_25m',
  'f.failed_logins_20m',
  'f.failed_logins_30m',
  'f.failed_logins_45m',
  'f.failed_logins_60m',
  'f.last_memo',
  'f.last_out_memo',
  'f.last_reset_method',
  'f.mins_since_device_change',
  'f.mins_since_fail',
  'f.mins_since_login',
  'f.mins_since_out',
  'f.mins_since_reset',
  'f.mins_since_sim_swap',
  'f.new_device',
  'f.out_cnt_60m',
  'f.out_count_10m',
  'f.out_count_15m',
  'f.out_count_20m',
  'f.out_count_25m',
  'f.out_count_30m',
  'f.out_new_sum_90m',
  'f.out_sum_30m_inc',
  'f.out_sum_15m',
  'f.out_sum_30m',
  'f.out_sum_60m',
  'f.out_sum_90m',
  'f.payers_60m',
  'f.senders_15m',
  'f.senders_to_cp_60m',
  'f.small_card_10m',
  'f.tr_max_60m',
]);

export function isOutputFactKeyword(fact: string): boolean {
  return BUILTIN_FACT_KEYWORDS.has(fact) || ALL_FEATURE_KEYWORDS.has(fact);
}

export function isKnownTableFact(fact: string): boolean {
  return fact.startsWith('event.') || isOutputFactKeyword(fact);
}
