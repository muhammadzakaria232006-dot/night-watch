import type { EventType } from './events.js';

export type FactScalar = string | number | bigint | boolean | null;

export type FeatureGroupingKey =
  | 'account_id'
  | 'customer.id'
  | 'card_id'
  | 'device_id'
  | 'counterparty.account_id';

export type FeatureAggregation =
  | 'count'
  | 'sum_amount'
  | 'max_amount'
  | 'distinct_count'
  | 'latest_field'
  | 'mins_since';

export interface FeatureDefinition {
  keyword: string;
  dataType: 'integer' | 'string';
  sourceEventTypes: EventType[];
  groupingKey: FeatureGroupingKey;
  windowMinutes: number | null;
  includeCurrentEvent: boolean;
  emptyValue: 0 | null;
  aggregation: FeatureAggregation;
  targetField?: string;
  filterType?: 'amount_gte_10000' | 'amount_lte_100' | 'success_true' | 'success_false' | 'first_seen_missing';
}

export interface BuiltinFactDefinition {
  keyword: string;
  dataType: 'integer' | 'boolean';
  applicableTypes: EventType[];
}

export interface HistoricalEventRecord {
  seq: number;
  type: EventType;
  tsMs: number;
  accountId: string | null;
  customerId: string | null;
  cardId: string | null;
  deviceId: string | null;
  counterpartyAccountId: string | null;
  beneficiaryAccountId: string | null;
  agentId: string | null;
  amount: bigint | null;
  success: boolean | null;
  memo: string | null;
  method: string | null;
  newDeviceId: string | null;
  counterpartyFirstSeen: string | null;
}
