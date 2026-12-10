import type { FactMap } from '../rules/condition-evaluator.js';
import { BUILTIN_FACT_KEYWORDS } from '../rules/keyword-registry.js';
import { MONEY_OUT_TYPES, type NightWatchEvent } from '../types/events.js';
import type { FactScalar, HistoricalEventRecord } from '../types/features.js';
import {
  diffDhakaCalendarDays,
  getDhakaHour,
  wholeMinutesBetween,
} from '../utils/date-time.js';
import { normalizeWholeNumber } from '../utils/json.js';
import { computeFeatureValue } from './feature-calculator.js';
import { FEATURE_DEFINITIONS } from './feature-registry.js';

export interface FactResolutionContext {
  event: NightWatchEvent;
  accountBalanceBefore: bigint | null;
  history: HistoricalEventRecord[];
  confirmedFraudPayees: Set<string>;
  enabledFactKeys: string[];
}

function populateEventFields(event: NightWatchEvent, map: FactMap): void {
  map.set('event.type', event.type);

  if ('account_id' in event) {
    map.set('event.account_id', event.account_id);
  }
  if ('amount' in event) {
    map.set('event.amount', normalizeWholeNumber(event.amount));
  }
  if ('customer' in event && event.customer) {
    map.set('event.customer.id', event.customer.id);
    map.set('event.customer.segment', event.customer.segment);
    map.set('event.customer.age_band', event.customer.age_band);
    map.set('event.customer.account_age_days', event.customer.account_age_days);
    map.set('event.customer.last_active_days', event.customer.last_active_days);
    map.set(
      'event.customer.avg_monthly_out',
      normalizeWholeNumber(event.customer.avg_monthly_out),
    );
    map.set('event.customer.home_geo', event.customer.home_geo);
  }
  if ('geo' in event) {
    map.set('event.geo', event.geo);
  }
  if ('device_id' in event) {
    map.set('event.device_id', event.device_id);
  }
  if ('memo' in event) {
    map.set('event.memo', event.memo ?? null);
  }

  switch (event.type) {
    case 'TRANSFER':
      map.set('event.rail', event.rail);
      map.set('event.counterparty.account_id', event.counterparty.account_id);
      map.set('event.counterparty.bank', event.counterparty.bank);
      map.set('event.counterparty.name', event.counterparty.name);
      map.set('event.counterparty.first_seen', event.counterparty.first_seen);
      break;
    case 'MFS_CASHOUT':
      map.set('event.agent_id', event.agent_id);
      break;
    case 'CARD_TXN':
      map.set('event.card_id', event.card_id);
      map.set('event.merchant.id', event.merchant.id);
      map.set('event.merchant.category', event.merchant.category);
      map.set('event.merchant.country', event.merchant.country);
      map.set('event.entry_mode', event.entry_mode);
      break;
    case 'BILL_PAY':
      map.set('event.biller_category', event.biller_category);
      break;
    case 'SALARY_CREDIT':
      map.set('event.source', event.source);
      break;
    case 'REMITTANCE_IN':
      map.set('event.source_country', event.source_country);
      break;
    case 'LOGIN':
      map.set('event.success', event.success);
      break;
    case 'DEVICE_CHANGE':
      map.set('event.old_device_id', event.old_device_id);
      map.set('event.new_device_id', event.new_device_id);
      break;
    case 'PASSWORD_RESET':
      map.set('event.method', event.method);
      break;
    case 'BENEFICIARY_ADD':
      map.set('event.beneficiary.account_id', event.beneficiary.account_id);
      map.set('event.beneficiary.bank', event.beneficiary.bank);
      map.set('event.beneficiary.name', event.beneficiary.name);
      break;
    case 'ANALYST_VERDICT':
      map.set('event.ref_seq', event.ref_seq);
      map.set('event.verdict', event.verdict);
      break;
  }
}

export function computeBuiltinFact(
  keyword: string,
  ctx: FactResolutionContext,
): FactScalar {
  const { event, accountBalanceBefore, history, confirmedFraudPayees } = ctx;
  const isMoneyOut = MONEY_OUT_TYPES.has(event.type);

  switch (keyword) {
    case 'account.balance':
      return isMoneyOut && accountBalanceBefore !== null
        ? normalizeWholeNumber(accountBalanceBefore)
        : null;

    case 'txn.hour':
      return isMoneyOut ? getDhakaHour(event.tsMs) : null;

    case 'txn.geo_is_home':
      if (!isMoneyOut || !('geo' in event) || !('customer' in event)) {
        return null;
      }
      return event.geo === event.customer.home_geo;

    case 'txn.amount_pct_of_monthly_avg': {
      if (!isMoneyOut || !('amount' in event) || !('customer' in event)) {
        return null;
      }
      const denom = event.customer.avg_monthly_out > 1n ? event.customer.avg_monthly_out : 1n;
      const pct = (event.amount * 100n) / denom;
      return normalizeWholeNumber(pct);
    }

    case 'counterparty.is_new':
      return event.type === 'TRANSFER' ? event.counterparty.first_seen === null : null;

    case 'counterparty.first_seen_days':
      if (event.type !== 'TRANSFER' || event.counterparty.first_seen === null) {
        return null;
      }
      return diffDhakaCalendarDays(event.counterparty.first_seen, event.tsMs);

    case 'counterparty.confirmed_fraud':
      return event.type === 'TRANSFER'
        ? confirmedFraudPayees.has(event.counterparty.account_id)
        : null;

    case 'counterparty.mins_since_beneficiary_add': {
      if (event.type !== 'TRANSFER') {
        return null;
      }
      const custId = event.customer.id;
      const payeeId = event.counterparty.account_id;
      let latestMatch: HistoricalEventRecord | null = null;
      for (const rec of history) {
        if (
          rec.seq < event.seq &&
          rec.type === 'BENEFICIARY_ADD' &&
          rec.customerId === custId &&
          rec.beneficiaryAccountId === payeeId
        ) {
          if (!latestMatch || rec.seq > latestMatch.seq) {
            latestMatch = rec;
          }
        }
      }
      if (!latestMatch) {
        return null;
      }
      return wholeMinutesBetween(latestMatch.tsMs, event.tsMs);
    }

    default:
      return null;
  }
}

export function resolveFactsForEvent(ctx: FactResolutionContext): {
  factMap: FactMap;
  responseFacts: Record<string, FactScalar>;
} {
  const factMap: FactMap = new Map<string, FactScalar>();
  populateEventFields(ctx.event, factMap);

  const responseFacts: Record<string, FactScalar> = {};

  for (const key of ctx.enabledFactKeys) {
    let val: FactScalar = null;
    if (BUILTIN_FACT_KEYWORDS.has(key)) {
      val = computeBuiltinFact(key, ctx);
    } else if (key in FEATURE_DEFINITIONS) {
      val = computeFeatureValue(key, ctx.event, ctx.history);
    }
    factMap.set(key, val);
    responseFacts[key] = val;
  }

  return { factMap, responseFacts };
}
