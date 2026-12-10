import type { NightWatchEvent } from '../types/events.js';
import type {
  FactScalar,
  FeatureDefinition,
  FeatureGroupingKey,
  HistoricalEventRecord,
} from '../types/features.js';
import { wholeMinutesBetween } from '../utils/date-time.js';
import { normalizeWholeNumber } from '../utils/json.js';
import { FEATURE_DEFINITIONS } from './feature-registry.js';

export function extractGroupingKeyFromEvent(
  event: NightWatchEvent,
  key: FeatureGroupingKey,
): string | null {
  switch (key) {
    case 'account_id':
      return 'account_id' in event && typeof event.account_id === 'string'
        ? event.account_id
        : null;
    case 'customer.id':
      return 'customer' in event && event.customer && typeof event.customer.id === 'string'
        ? event.customer.id
        : null;
    case 'card_id':
      return event.type === 'CARD_TXN' ? event.card_id : null;
    case 'device_id':
      return 'device_id' in event && typeof event.device_id === 'string' ? event.device_id : null;
    case 'counterparty.account_id':
      return event.type === 'TRANSFER' ? event.counterparty.account_id : null;
  }
}

function extractGroupingKeyFromRecord(
  rec: HistoricalEventRecord,
  key: FeatureGroupingKey,
): string | null {
  switch (key) {
    case 'account_id':
      return rec.accountId;
    case 'customer.id':
      return rec.customerId;
    case 'card_id':
      return rec.cardId;
    case 'device_id':
      return rec.deviceId;
    case 'counterparty.account_id':
      return rec.counterpartyAccountId;
  }
}

export function eventToHistoricalRecord(event: NightWatchEvent): HistoricalEventRecord {
  return {
    seq: event.seq,
    type: event.type,
    tsMs: event.tsMs,
    accountId: 'account_id' in event ? event.account_id : null,
    customerId: 'customer' in event && event.customer ? event.customer.id : null,
    cardId: event.type === 'CARD_TXN' ? event.card_id : null,
    deviceId: 'device_id' in event ? event.device_id : null,
    counterpartyAccountId: event.type === 'TRANSFER' ? event.counterparty.account_id : null,
    beneficiaryAccountId: event.type === 'BENEFICIARY_ADD' ? event.beneficiary.account_id : null,
    agentId: event.type === 'MFS_CASHOUT' ? event.agent_id : null,
    amount: 'amount' in event ? event.amount : null,
    success: event.type === 'LOGIN' ? event.success : null,
    memo: 'memo' in event && event.memo !== undefined ? event.memo : null,
    method: event.type === 'PASSWORD_RESET' ? event.method : null,
    newDeviceId: event.type === 'DEVICE_CHANGE' ? event.new_device_id : null,
    counterpartyFirstSeen: event.type === 'TRANSFER' ? event.counterparty.first_seen : null,
  };
}

function matchesFilter(rec: HistoricalEventRecord, def: FeatureDefinition): boolean {
  switch (def.filterType) {
    case undefined:
      return true;
    case 'amount_gte_10000':
      return rec.amount !== null && rec.amount >= 10000n;
    case 'amount_lte_100':
      return rec.amount !== null && rec.amount <= 100n;
    case 'success_false':
      return rec.success === false;
    case 'success_true':
      return rec.success === true;
    case 'first_seen_missing':
      return rec.counterpartyFirstSeen === null;
  }
}

function extractTargetField(rec: HistoricalEventRecord, targetField: string): FactScalar {
  switch (targetField) {
    case 'agentId':
      return rec.agentId;
    case 'accountId':
      return rec.accountId;
    case 'customerId':
      return rec.customerId;
    case 'deviceId':
      return rec.deviceId;
    case 'memo':
      return rec.memo;
    case 'method':
      return rec.method;
    case 'newDeviceId':
      return rec.newDeviceId;
    default:
      return null;
  }
}

export function computeFeatureValue(
  keyword: string,
  currentEvent: NightWatchEvent,
  history: HistoricalEventRecord[],
): FactScalar {
  const def = FEATURE_DEFINITIONS[keyword];
  if (!def) {
    return null;
  }

  // Rule Language §1.6.3: If the current event has no value at the feature's key, the feature is missing.
  const currentKeyVal = extractGroupingKeyFromEvent(currentEvent, def.groupingKey);
  if (currentKeyVal === null) {
    return null;
  }

  const allowedTypes = new Set(def.sourceEventTypes);
  const windowMinMs =
    def.windowMinutes !== null ? currentEvent.tsMs - def.windowMinutes * 60_000 : null;
  const windowMaxMs = currentEvent.tsMs;

  const matchingRecords: HistoricalEventRecord[] = [];
  for (const rec of history) {
    if (rec.seq >= currentEvent.seq) continue;
    if (!allowedTypes.has(rec.type)) continue;
    if (extractGroupingKeyFromRecord(rec, def.groupingKey) !== currentKeyVal) continue;
    if (!matchesFilter(rec, def)) continue;
    if (windowMinMs !== null && (rec.tsMs < windowMinMs || rec.tsMs > windowMaxMs)) continue;
    matchingRecords.push(rec);
  }

  if (def.includeCurrentEvent) {
    const curRec = eventToHistoricalRecord(currentEvent);
    if (
      allowedTypes.has(curRec.type) &&
      extractGroupingKeyFromRecord(curRec, def.groupingKey) === currentKeyVal &&
      matchesFilter(curRec, def)
    ) {
      matchingRecords.push(curRec);
    }
  }

  switch (def.aggregation) {
    case 'count': {
      return matchingRecords.length;
    }
    case 'sum_amount': {
      let sum = 0n;
      for (const rec of matchingRecords) {
        if (rec.amount !== null) {
          sum += rec.amount;
        }
      }
      return normalizeWholeNumber(sum);
    }
    case 'max_amount': {
      let maxVal: bigint | null = null;
      for (const rec of matchingRecords) {
        if (rec.amount !== null && (maxVal === null || rec.amount > maxVal)) {
          maxVal = rec.amount;
        }
      }
      return maxVal !== null ? normalizeWholeNumber(maxVal) : null;
    }
    case 'distinct_count': {
      const seen = new Set<string>();
      const field = def.targetField!;
      for (const rec of matchingRecords) {
        const val = extractTargetField(rec, field);
        if (val !== null && val !== undefined) {
          seen.add(`${typeof val}:${String(val)}`);
        }
      }
      return seen.size;
    }
    case 'latest_field': {
      if (matchingRecords.length === 0) {
        return null;
      }
      // Latest earlier event in seq order
      let latest = matchingRecords[0]!;
      for (let i = 1; i < matchingRecords.length; i += 1) {
        if (matchingRecords[i]!.seq > latest.seq) {
          latest = matchingRecords[i]!;
        }
      }
      return extractTargetField(latest, def.targetField!);
    }
    case 'mins_since': {
      if (matchingRecords.length === 0) {
        return null;
      }
      let latest = matchingRecords[0]!;
      for (let i = 1; i < matchingRecords.length; i += 1) {
        if (matchingRecords[i]!.seq > latest.seq) {
          latest = matchingRecords[i]!;
        }
      }
      return wholeMinutesBetween(latest.tsMs, currentEvent.tsMs);
    }
  }
}
