import { describe, expect, it } from 'vitest';
import {
  diffDhakaCalendarDays,
  getDhakaHour,
  getDhakaHourBucketKey,
  parseCalendarDateUtcMs,
  parseDhakaTimestampMs,
  wholeMinutesBetween,
} from '../../utils/date-time.js';
import {
  canonicalizeJson,
  compareCodePoints,
  normalizeWholeNumber,
  parseJsonWithBigInt,
  stringifyJsonWithBigInt,
} from '../../utils/json.js';

describe('date-time utilities', () => {
  it('parses valid Dhaka timestamps and rejects invalid dates/formats', () => {
    const ms = parseDhakaTimestampMs('2026-12-10T23:20:00+06:00');
    expect(ms).toBe(Date.UTC(2026, 11, 10, 17, 20, 0));

    expect(parseDhakaTimestampMs('2026-02-30T10:00:00+06:00')).toBeNull();
    expect(parseDhakaTimestampMs('2026-12-10T24:00:00+06:00')).toBeNull();
    expect(parseDhakaTimestampMs('2026-12-10T23:20:00Z')).toBeNull();
    expect(parseDhakaTimestampMs('not-a-timestamp')).toBeNull();
  });

  it('computes Dhaka hour and hour bucket accurately across midnight', () => {
    const beforeMidnight = parseDhakaTimestampMs('2026-12-10T23:59:59+06:00')!;
    const afterMidnight = parseDhakaTimestampMs('2026-12-11T00:00:00+06:00')!;
    expect(getDhakaHour(beforeMidnight)).toBe(23);
    expect(getDhakaHourBucketKey(beforeMidnight)).toBe('2026-12-10T23');
    expect(getDhakaHour(afterMidnight)).toBe(0);
    expect(getDhakaHourBucketKey(afterMidnight)).toBe('2026-12-11T00');
  });

  it('calculates Dhaka calendar day differences and floored minutes', () => {
    const ts = parseDhakaTimestampMs('2026-12-11T00:05:00+06:00')!;
    expect(diffDhakaCalendarDays('2026-12-10', ts)).toBe(1);
    expect(diffDhakaCalendarDays('2026-12-11', ts)).toBe(0);
    expect(parseCalendarDateUtcMs('2026-02-29')).toBeNull();

    const earlier = parseDhakaTimestampMs('2026-12-10T23:05:00+06:00')!;
    const later = parseDhakaTimestampMs('2026-12-10T23:20:59+06:00')!;
    expect(wholeMinutesBetween(earlier, later)).toBe(15);
  });
});

describe('json & bigint utilities', () => {
  it('preserves >53-bit integers through parse and stringify', () => {
    const raw = '{"amount":9007199254740995,"small":42}';
    const parsed = parseJsonWithBigInt(raw) as { amount: bigint; small: number };
    expect(typeof parsed.amount).toBe('bigint');
    expect(parsed.amount).toBe(9007199254740995n);
    expect(parsed.small).toBe(42);
    expect(stringifyJsonWithBigInt(parsed)).toBe(raw);
    expect(normalizeWholeNumber(9007199254740995n)).toBe(9007199254740995n);
    expect(normalizeWholeNumber(42n)).toBe(42);
  });

  it('canonicalizes JSON ignoring key order and preserves types', () => {
    const a = { b: 1, a: [true, '1', 1] };
    const b = { a: [true, '1', 1], b: 1 };
    expect(canonicalizeJson(a)).toBe(canonicalizeJson(b));
    expect(canonicalizeJson({ v: '1' })).not.toBe(canonicalizeJson({ v: 1 }));
  });

  it('compares strings by Unicode code points', () => {
    expect(compareCodePoints('R-1', 'R-2')).toBeLessThan(0);
    expect(compareCodePoints('R-10', 'R-2')).toBeLessThan(0);
    expect(compareCodePoints('A', 'a')).toBeLessThan(0);
  });
});
