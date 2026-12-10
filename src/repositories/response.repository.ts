import type { EventResponse } from '@prisma/client';
import type { DbClient } from './db-types.js';

export const responseRepository = {
  async findBySessionAndSeq(
    db: DbClient,
    sessionId: string,
    seq: number,
  ): Promise<EventResponse | null> {
    return db.eventResponse.findUnique({
      where: { sessionId_seq: { sessionId, seq } },
    });
  },

  async create(
    db: DbClient,
    data: {
      sessionId: string;
      seq: number;
      payloadHash: string;
      canonicalPayload: string;
      statusCode: number;
      responseBody: string;
    },
  ): Promise<void> {
    await db.eventResponse.create({ data });
  },
};
