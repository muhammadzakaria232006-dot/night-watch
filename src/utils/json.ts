import crypto from 'node:crypto';

const INTEGER_TOKEN_REGEX = /^-?(?:0|[1-9]\d*)$/;

interface JsonWithRaw {
  rawJSON?: (rawText: string) => unknown;
  parse(
    text: string,
    reviver?: (key: string, value: unknown, context?: { source?: string }) => unknown,
  ): unknown;
}

const jsonExt = JSON as unknown as JsonWithRaw;

/**
 * Parses a JSON string while preserving integers beyond IEEE-754 safe integer range as BigInt.
 */
export function parseJsonWithBigInt(rawText: string): unknown {
  return jsonExt.parse(rawText, (_key, value: unknown, context?: { source?: string }) => {
    if (
      typeof value === 'number' &&
      context?.source !== undefined &&
      INTEGER_TOKEN_REGEX.test(context.source) &&
      !Number.isSafeInteger(value)
    ) {
      return BigInt(context.source);
    }
    return value;
  });
}

/**
 * Serializes a value to JSON, turning BigInt values into unquoted JSON numbers.
 */
export function stringifyJsonWithBigInt(value: unknown): string {
  if (typeof jsonExt.rawJSON === 'function') {
    const rawJSON = jsonExt.rawJSON;
    return JSON.stringify(value, (_key, val: unknown) => {
      if (typeof val === 'bigint') {
        return rawJSON(val.toString());
      }
      return val;
    });
  }
  return canonicalizeJson(value);
}

/**
 * Compares two strings by Unicode code-point order.
 */
export function compareCodePoints(a: string, b: string): number {
  const iterA = a[Symbol.iterator]();
  const iterB = b[Symbol.iterator]();
  while (true) {
    const nextA = iterA.next();
    const nextB = iterB.next();
    if (nextA.done && nextB.done) return 0;
    if (nextA.done) return -1;
    if (nextB.done) return 1;
    const cpA = nextA.value.codePointAt(0)!;
    const cpB = nextB.value.codePointAt(0)!;
    if (cpA !== cpB) {
      return cpA - cpB;
    }
  }
}

/**
 * Produces a deterministic canonical JSON representation (sorted object keys, preserving BigInt numbers).
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalizeJson(item))).join(',')}]`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort(compareCodePoints);
    const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
    return `{${entries.join(',')}}`;
  }
  return 'null';
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function isWholeNumber(val: unknown): val is number | bigint {
  return typeof val === 'bigint' || (typeof val === 'number' && Number.isInteger(val));
}

export function toBigInt(val: number | bigint): bigint {
  return typeof val === 'bigint' ? val : BigInt(val);
}

/**
 * Converts a BigInt back to a JS safe integer if within safe bounds, otherwise leaves as BigInt
 * so JSON serialization preserves exact precision.
 */
export function normalizeWholeNumber(val: bigint): number | bigint {
  if (val >= BigInt(Number.MIN_SAFE_INTEGER) && val <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(val);
  }
  return val;
}
