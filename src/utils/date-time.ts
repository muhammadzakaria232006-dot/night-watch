const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_MINUTE = 60 * 1000;

const TIMESTAMP_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\+06:00)$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() + 1 === month &&
    probe.getUTCDate() === day
  );
}

/**
 * Parses an official Night Watch timestamp (YYYY-MM-DDTHH:MM:SS+06:00) into epoch milliseconds.
 * Returns null if the format or calendar/clock values are invalid.
 */
export function parseDhakaTimestampMs(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = TIMESTAMP_REGEX.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }

  return Date.UTC(year, month - 1, day, hour, minute, second) - DHAKA_OFFSET_MS;
}

/**
 * Parses a YYYY-MM-DD calendar date string and returns UTC midnight milliseconds of that date,
 * or null if invalid.
 */
export function parseCalendarDateUtcMs(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = DATE_REGEX.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  return Date.UTC(year, month - 1, day);
}

/**
 * Returns the hour (0-23) in Dhaka (UTC+06:00) for the given epoch millisecond timestamp.
 */
export function getDhakaHour(tsMs: number): number {
  const dhakaDate = new Date(tsMs + DHAKA_OFFSET_MS);
  return dhakaDate.getUTCHours();
}

/**
 * Returns the Dhaka clock hour bucket key (YYYY-MM-DDTHH) for hold capacity tracking.
 */
export function getDhakaHourBucketKey(tsMs: number): string {
  const dhakaDate = new Date(tsMs + DHAKA_OFFSET_MS);
  const year = String(dhakaDate.getUTCFullYear()).padStart(4, '0');
  const month = String(dhakaDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dhakaDate.getUTCDate()).padStart(2, '0');
  const hour = String(dhakaDate.getUTCHours()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}`;
}

/**
 * Returns whole Dhaka calendar days between `firstSeenDate` (YYYY-MM-DD) and `eventTsMs`.
 */
export function diffDhakaCalendarDays(firstSeenDate: string, eventTsMs: number): number | null {
  const firstSeenUtcMs = parseCalendarDateUtcMs(firstSeenDate);
  if (firstSeenUtcMs === null) {
    return null;
  }
  const dhakaEvent = new Date(eventTsMs + DHAKA_OFFSET_MS);
  const eventDayUtcMs = Date.UTC(
    dhakaEvent.getUTCFullYear(),
    dhakaEvent.getUTCMonth(),
    dhakaEvent.getUTCDate(),
  );
  return Math.trunc((eventDayUtcMs - firstSeenUtcMs) / MS_PER_DAY);
}

/**
 * Whole minutes rounded down between two timestamps (earlierTsMs <= currentTsMs).
 */
export function wholeMinutesBetween(earlierTsMs: number, currentTsMs: number): number {
  return Math.floor((currentTsMs - earlierTsMs) / MS_PER_MINUTE);
}
