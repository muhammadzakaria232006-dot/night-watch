import type { DbClient } from '../repositories/db-types.js';
import { responseRepository } from '../repositories/response.repository.js';
import type { DecideResult } from '../types/decisions.js';
import { ApiError } from '../utils/errors.js';
import {
  canonicalizeJson,
  parseJsonWithBigInt,
  sha256Hex,
  stringifyJsonWithBigInt,
} from '../utils/json.js';

export interface CanonicalPayloadInfo {
  canonicalPayload: string;
  payloadHash: string;
}

export function buildCanonicalPayloadInfo(rawPayload: unknown): CanonicalPayloadInfo {
  const canonicalPayload = canonicalizeJson(rawPayload);
  const payloadHash = sha256Hex(canonicalPayload);
  return { canonicalPayload, payloadHash };
}

export const idempotencyManager = {
  async checkStoredResponse(
    db: DbClient,
    sessionId: string,
    seq: number,
    payloadInfo: CanonicalPayloadInfo,
  ): Promise<DecideResult | null> {
    const existing = await responseRepository.findBySessionAndSeq(db, sessionId, seq);
    if (!existing) {
      return null;
    }

    if (
      existing.payloadHash !== payloadInfo.payloadHash ||
      existing.canonicalPayload !== payloadInfo.canonicalPayload
    ) {
      throw new ApiError(409, 'PAYLOAD_MISMATCH');
    }

    return {
      statusCode: existing.statusCode,
      body: parseJsonWithBigInt(existing.responseBody) as DecideResult['body'],
    };
  },

  async saveStoredResponse(
    db: DbClient,
    sessionId: string,
    seq: number,
    payloadInfo: CanonicalPayloadInfo,
    result: DecideResult,
  ): Promise<void> {
    await responseRepository.create(db, {
      sessionId,
      seq,
      payloadHash: payloadInfo.payloadHash,
      canonicalPayload: payloadInfo.canonicalPayload,
      statusCode: result.statusCode,
      responseBody: stringifyJsonWithBigInt(result.body),
    });
  },
};
