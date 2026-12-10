import type {
  EventType,
  NightWatchEvent,
  RawRulesetInput,
  SessionAccountConfig,
  SessionConfig,
} from '../types/events.js';
import { parseCalendarDateUtcMs, parseDhakaTimestampMs } from '../utils/date-time.js';
import { ApiError } from '../utils/errors.js';
import { isWholeNumber, toBigInt } from '../utils/json.js';
import {
  isKnownEventType,
  isValidCustomerAgeBand,
  isValidCustomerSegment,
  isValidEntryMode,
  isValidFraudReason,
  isValidRail,
  isValidRuleDecision,
  isValidVerdict,
  REQUIRED_FIELDS_BY_TYPE,
} from './event-type.validator.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function requirePresent(obj: Record<string, unknown>, key: string): unknown {
  if (!hasOwn(obj, key) || obj[key] === undefined || obj[key] === null) {
    throw new ApiError(400, 'MISSING_FIELD');
  }
  return obj[key];
}

function requireNonEmptyString(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return value;
}

function requireString(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return value;
}

function requireSafeNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return value;
}

function requireSafePosInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return value;
}

function requireWholeNonNegBigInt(value: unknown): bigint {
  if (!isWholeNumber(value)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const big = toBigInt(value);
  if (big < 0n) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return big;
}

function requireWholePosBigInt(value: unknown): bigint {
  if (!isWholeNumber(value)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const big = toBigInt(value);
  if (big <= 0n) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return big;
}

function requireTimestamp(value: unknown): { raw: string; ms: number } {
  if (typeof value !== 'string') {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const ms = parseDhakaTimestampMs(value);
  if (ms === null) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  return { raw: value, ms };
}

function validateCustomerBlock(raw: unknown) {
  if (!isPlainObject(raw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const idRaw = requirePresent(raw, 'id');
  const segmentRaw = requirePresent(raw, 'segment');
  const ageBandRaw = requirePresent(raw, 'age_band');
  const accountAgeRaw = requirePresent(raw, 'account_age_days');
  const lastActiveRaw = requirePresent(raw, 'last_active_days');
  const avgMonthlyRaw = requirePresent(raw, 'avg_monthly_out');
  const homeGeoRaw = requirePresent(raw, 'home_geo');

  const id = requireNonEmptyString(idRaw);
  if (!isValidCustomerSegment(segmentRaw)) throw new ApiError(400, 'INVALID_FIELD');
  if (!isValidCustomerAgeBand(ageBandRaw)) throw new ApiError(400, 'INVALID_FIELD');
  const account_age_days = requireSafeNonNegInt(accountAgeRaw);
  const last_active_days = requireSafeNonNegInt(lastActiveRaw);
  const avg_monthly_out = requireWholeNonNegBigInt(avgMonthlyRaw);
  const home_geo = requireString(homeGeoRaw);

  return {
    id,
    segment: segmentRaw as NightWatchEvent & { type: 'SIM_SWAP' } extends { customer: infer C }
      ? C extends { segment: infer S }
        ? S
        : never
      : never,
    age_band: ageBandRaw as NightWatchEvent & { type: 'SIM_SWAP' } extends { customer: infer C }
      ? C extends { age_band: infer A }
        ? A
        : never
      : never,
    account_age_days,
    last_active_days,
    avg_monthly_out,
    home_geo,
  };
}

function validateCounterpartyBlock(raw: unknown) {
  if (!isPlainObject(raw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const accountIdRaw = requirePresent(raw, 'account_id');
  const bankRaw = requirePresent(raw, 'bank');
  const nameRaw = requirePresent(raw, 'name');
  if (!hasOwn(raw, 'first_seen') || raw.first_seen === undefined) {
    throw new ApiError(400, 'MISSING_FIELD');
  }
  const firstSeenRaw = raw.first_seen;

  const account_id = requireNonEmptyString(accountIdRaw);
  const bank = requireString(bankRaw);
  const name = requireString(nameRaw);

  let first_seen: string | null = null;
  if (firstSeenRaw !== null) {
    if (typeof firstSeenRaw !== 'string' || parseCalendarDateUtcMs(firstSeenRaw) === null) {
      throw new ApiError(400, 'INVALID_FIELD');
    }
    first_seen = firstSeenRaw;
  }

  return { account_id, bank, name, first_seen };
}

function validateBeneficiaryBlock(raw: unknown) {
  if (!isPlainObject(raw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const accountIdRaw = requirePresent(raw, 'account_id');
  const bankRaw = requirePresent(raw, 'bank');
  const nameRaw = requirePresent(raw, 'name');

  return {
    account_id: requireNonEmptyString(accountIdRaw),
    bank: requireString(bankRaw),
    name: requireString(nameRaw),
  };
}

function validateMerchantBlock(raw: unknown) {
  if (!isPlainObject(raw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const idRaw = requirePresent(raw, 'id');
  const categoryRaw = requirePresent(raw, 'category');
  const countryRaw = requirePresent(raw, 'country');

  return {
    id: requireNonEmptyString(idRaw),
    category: requireString(categoryRaw),
    country: requireString(countryRaw),
  };
}

function validateRulesetBlock(raw: unknown): RawRulesetInput {
  if (!isPlainObject(raw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const versionRaw = requirePresent(raw, 'version');
  const defaultRaw = requirePresent(raw, 'default');
  const rulesRaw = requirePresent(raw, 'rules');

  const version = requireString(versionRaw);
  if (!isPlainObject(defaultRaw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const defaultDecision = requirePresent(defaultRaw, 'decision');
  const defaultReason = requirePresent(defaultRaw, 'reason');
  if (!isValidRuleDecision(defaultDecision) || !isValidFraudReason(defaultReason)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  if (!Array.isArray(rulesRaw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }

  const rules = rulesRaw.map((item) => {
    if (!isPlainObject(item)) {
      throw new ApiError(400, 'INVALID_FIELD');
    }
    const idRaw = requirePresent(item, 'id');
    const priorityRaw = requirePresent(item, 'priority');
    const enabledRaw = requirePresent(item, 'enabled');
    const textRaw = requirePresent(item, 'text');
    if (typeof priorityRaw !== 'number' || !Number.isSafeInteger(priorityRaw)) {
      throw new ApiError(400, 'INVALID_FIELD');
    }
    if (typeof enabledRaw !== 'boolean') {
      throw new ApiError(400, 'INVALID_FIELD');
    }
    return {
      id: requireNonEmptyString(idRaw),
      priority: priorityRaw,
      enabled: enabledRaw,
      text: requireString(textRaw),
    };
  });

  return {
    version,
    default: {
      decision: defaultDecision as RawRulesetInput['default']['decision'],
      reason: defaultReason as RawRulesetInput['default']['reason'],
    },
    rules,
  };
}

function validateSessionConfig(raw: unknown): SessionConfig {
  if (!isPlainObject(raw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const nightStartRaw = requirePresent(raw, 'night_start');
  const nightEndRaw = requirePresent(raw, 'night_end');
  const holdCapRaw = requirePresent(raw, 'hold_capacity_per_hour');
  const gapTimeoutRaw = requirePresent(raw, 'gap_timeout_ms');
  const accountsRaw = requirePresent(raw, 'accounts');
  const rulesRaw = requirePresent(raw, 'rules');

  const nightStart = requireTimestamp(nightStartRaw).raw;
  const nightEnd = requireTimestamp(nightEndRaw).raw;
  const hold_capacity_per_hour = requireSafeNonNegInt(holdCapRaw);
  const gap_timeout_ms = requireSafeNonNegInt(gapTimeoutRaw);

  if (!Array.isArray(accountsRaw)) {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  const accounts: SessionAccountConfig[] = accountsRaw.map((acc) => {
    if (!isPlainObject(acc)) {
      throw new ApiError(400, 'INVALID_FIELD');
    }
    const accountId = requireNonEmptyString(requirePresent(acc, 'account_id'));
    const customerId = requireNonEmptyString(requirePresent(acc, 'customer_id'));
    const balance = requireWholeNonNegBigInt(requirePresent(acc, 'balance'));
    return {
      account_id: accountId,
      customer_id: customerId,
      balance,
    };
  });

  const rules = validateRulesetBlock(rulesRaw);

  return {
    night_start: nightStart,
    night_end: nightEnd,
    hold_capacity_per_hour,
    gap_timeout_ms,
    accounts,
    rules,
  };
}

/**
 * Validates raw parsed JSON payload against the official Problem Statement Request Schema.
 * Throws ApiError(400, ...) on any schema or validation error. Unknown fields are ignored.
 */
export function validateEventPayload(rawBody: unknown): NightWatchEvent {
  if (!isPlainObject(rawBody)) {
    throw new ApiError(400, 'MALFORMED_JSON');
  }

  // Check required envelope presence first (including type before unknown-type check)
  const sessionIdRaw = requirePresent(rawBody, 'session_id');
  const seqRaw = requirePresent(rawBody, 'seq');
  const typeRaw = requirePresent(rawBody, 'type');
  const tsRaw = requirePresent(rawBody, 'ts');
  const receivedAtRaw = requirePresent(rawBody, 'received_at');

  if (typeof typeRaw !== 'string') {
    throw new ApiError(400, 'INVALID_FIELD');
  }
  if (!isKnownEventType(typeRaw)) {
    throw new ApiError(400, 'UNKNOWN_TYPE');
  }
  const type: EventType = typeRaw;

  // Check required top-level fields for this event type before type-checking values
  for (const field of REQUIRED_FIELDS_BY_TYPE[type]) {
    requirePresent(rawBody, field);
  }

  const session_id = requireNonEmptyString(sessionIdRaw);
  const seq = requireSafePosInt(seqRaw);
  const tsParsed = requireTimestamp(tsRaw);
  const receivedAtParsed = requireTimestamp(receivedAtRaw);

  const envelope = {
    session_id,
    seq,
    type,
    ts: tsParsed.raw,
    received_at: receivedAtParsed.raw,
    tsMs: tsParsed.ms,
  };

  switch (type) {
    case 'SESSION_START': {
      if (seq !== 1) {
        throw new ApiError(400, 'INVALID_FIELD');
      }
      const config = validateSessionConfig(rawBody.config);
      return { ...envelope, type: 'SESSION_START', config };
    }
    case 'SESSION_END': {
      return { ...envelope, type: 'SESSION_END' };
    }
    case 'RULES_UPDATE': {
      const rules = validateRulesetBlock(rawBody.rules);
      return { ...envelope, type: 'RULES_UPDATE', rules };
    }
    case 'ANALYST_VERDICT': {
      const ref_seq = requireSafePosInt(rawBody.ref_seq);
      if (!isValidVerdict(rawBody.verdict)) {
        throw new ApiError(400, 'INVALID_FIELD');
      }
      return {
        ...envelope,
        type: 'ANALYST_VERDICT',
        ref_seq,
        verdict: rawBody.verdict as 'FRAUD' | 'LEGIT',
      };
    }
    case 'BENEFICIARY_ADD': {
      return {
        ...envelope,
        type: 'BENEFICIARY_ADD',
        customer: validateCustomerBlock(rawBody.customer),
        beneficiary: validateBeneficiaryBlock(rawBody.beneficiary),
      };
    }
    case 'DEVICE_CHANGE': {
      return {
        ...envelope,
        type: 'DEVICE_CHANGE',
        customer: validateCustomerBlock(rawBody.customer),
        old_device_id: requireNonEmptyString(rawBody.old_device_id),
        new_device_id: requireNonEmptyString(rawBody.new_device_id),
      };
    }
    case 'LOGIN': {
      if (typeof rawBody.success !== 'boolean') {
        throw new ApiError(400, 'INVALID_FIELD');
      }
      return {
        ...envelope,
        type: 'LOGIN',
        customer: validateCustomerBlock(rawBody.customer),
        device_id: requireNonEmptyString(rawBody.device_id),
        geo: requireString(rawBody.geo),
        success: rawBody.success,
      };
    }
    case 'PASSWORD_RESET': {
      return {
        ...envelope,
        type: 'PASSWORD_RESET',
        customer: validateCustomerBlock(rawBody.customer),
        device_id: requireNonEmptyString(rawBody.device_id),
        method: requireString(rawBody.method),
      };
    }
    case 'SIM_SWAP': {
      return {
        ...envelope,
        type: 'SIM_SWAP',
        customer: validateCustomerBlock(rawBody.customer),
      };
    }
    case 'TRANSFER': {
      if (!isValidRail(rawBody.rail)) {
        throw new ApiError(400, 'INVALID_FIELD');
      }
      let memo: string | null | undefined = undefined;
      if (hasOwn(rawBody, 'memo') && rawBody.memo !== undefined && rawBody.memo !== null) {
        memo = requireString(rawBody.memo);
      } else if (rawBody.memo === null) {
        memo = null;
      }
      return {
        ...envelope,
        type: 'TRANSFER',
        customer: validateCustomerBlock(rawBody.customer),
        account_id: requireNonEmptyString(rawBody.account_id),
        amount: requireWholePosBigInt(rawBody.amount),
        rail: rawBody.rail as 'NPSB' | 'BEFTN' | 'RTGS' | 'INTERNAL',
        device_id: requireNonEmptyString(rawBody.device_id),
        geo: requireString(rawBody.geo),
        counterparty: validateCounterpartyBlock(rawBody.counterparty),
        memo,
      };
    }
    case 'MFS_CASHOUT': {
      let memo: string | null | undefined = undefined;
      if (hasOwn(rawBody, 'memo') && rawBody.memo !== undefined && rawBody.memo !== null) {
        memo = requireString(rawBody.memo);
      } else if (rawBody.memo === null) {
        memo = null;
      }
      return {
        ...envelope,
        type: 'MFS_CASHOUT',
        customer: validateCustomerBlock(rawBody.customer),
        account_id: requireNonEmptyString(rawBody.account_id),
        amount: requireWholePosBigInt(rawBody.amount),
        agent_id: requireNonEmptyString(rawBody.agent_id),
        geo: requireString(rawBody.geo),
        memo,
      };
    }
    case 'CARD_TXN': {
      if (!isValidEntryMode(rawBody.entry_mode)) {
        throw new ApiError(400, 'INVALID_FIELD');
      }
      return {
        ...envelope,
        type: 'CARD_TXN',
        customer: validateCustomerBlock(rawBody.customer),
        account_id: requireNonEmptyString(rawBody.account_id),
        amount: requireWholePosBigInt(rawBody.amount),
        card_id: requireNonEmptyString(rawBody.card_id),
        merchant: validateMerchantBlock(rawBody.merchant),
        entry_mode: rawBody.entry_mode as 'ONLINE' | 'POS',
      };
    }
    case 'BILL_PAY': {
      return {
        ...envelope,
        type: 'BILL_PAY',
        customer: validateCustomerBlock(rawBody.customer),
        account_id: requireNonEmptyString(rawBody.account_id),
        amount: requireWholePosBigInt(rawBody.amount),
        biller_category: requireString(rawBody.biller_category),
      };
    }
    case 'SALARY_CREDIT': {
      return {
        ...envelope,
        type: 'SALARY_CREDIT',
        customer: validateCustomerBlock(rawBody.customer),
        account_id: requireNonEmptyString(rawBody.account_id),
        amount: requireWholePosBigInt(rawBody.amount),
        source: requireString(rawBody.source),
      };
    }
    case 'REMITTANCE_IN': {
      return {
        ...envelope,
        type: 'REMITTANCE_IN',
        customer: validateCustomerBlock(rawBody.customer),
        account_id: requireNonEmptyString(rawBody.account_id),
        amount: requireWholePosBigInt(rawBody.amount),
        source_country: requireString(rawBody.source_country),
      };
    }
  }
}
