import type { Session } from '@prisma/client';
import type { DbClient } from './db-types.js';

export const sessionRepository = {
  async findById(db: DbClient, sessionId: string): Promise<Session | null> {
    return db.session.findUnique({ where: { id: sessionId } });
  },

  async lockForUpdate(db: DbClient, sessionId: string): Promise<Session | null> {
    const rows = await db.$queryRaw<
      Array<{
        id: string;
        night_start: Date;
        night_end: Date;
        hold_capacity_per_hour: number;
        gap_timeout_ms: number;
        next_seq: number;
        ended: boolean;
        active_ruleset_id: string | null;
        created_at: Date;
        updated_at: Date;
      }>
    >`SELECT id, night_start, night_end, hold_capacity_per_hour, gap_timeout_ms, next_seq, ended, active_ruleset_id, created_at, updated_at FROM sessions WHERE id = ${sessionId} FOR UPDATE`;

    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      nightStart: row.night_start,
      nightEnd: row.night_end,
      holdCapacityPerHour: row.hold_capacity_per_hour,
      gapTimeoutMs: row.gap_timeout_ms,
      nextSeq: row.next_seq,
      ended: row.ended,
      activeRulesetId: row.active_ruleset_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  },

  async create(
    db: DbClient,
    data: {
      id: string;
      nightStart: Date;
      nightEnd: Date;
      holdCapacityPerHour: number;
      gapTimeoutMs: number;
      nextSeq: number;
    },
  ): Promise<Session> {
    return db.session.create({ data });
  },

  async updateNextSeqAndState(
    db: DbClient,
    sessionId: string,
    updates: {
      nextSeq?: number;
      ended?: boolean;
      activeRulesetId?: string | null;
    },
  ): Promise<void> {
    await db.session.update({
      where: { id: sessionId },
      data: updates,
    });
  },
};
