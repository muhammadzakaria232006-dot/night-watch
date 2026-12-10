import { EventEmitter } from 'node:events';
import { Client } from 'pg';
import type { DbClient } from '../repositories/db-types.js';
import { logger } from '../utils/logger.js';

const NOTIFY_CHANNEL = 'nw_session_progress';

export class SessionProgressNotifier {
  private readonly emitter = new EventEmitter();
  private listenClient: Client | null = null;
  private started = false;

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  async start(databaseUrl?: string): Promise<void> {
    if (this.started || !databaseUrl) {
      return;
    }
    this.started = true;
    try {
      const needsSsl =
        databaseUrl.includes('sslmode=require') ||
        databaseUrl.includes('sslmode=verify-ca') ||
        databaseUrl.includes('sslmode=verify-full') ||
        databaseUrl.includes('render.com');
      const client = new Client({
        connectionString: databaseUrl,
        ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      });
      client.on('notification', (msg) => {
        if (msg.channel === NOTIFY_CHANNEL && msg.payload) {
          this.emitter.emit(`progress:${msg.payload}`);
        }
      });
      client.on('error', (err) => {
        logger.warn({ event: 'pg_listen_error', error: err.message });
      });
      await client.connect();
      await client.query(`LISTEN ${NOTIFY_CHANNEL}`);
      this.listenClient = client;
    } catch (err) {
      logger.warn({
        event: 'pg_listen_connect_failed',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async stop(): Promise<void> {
    this.started = false;
    if (this.listenClient) {
      try {
        await this.listenClient.end();
      } catch {
        // Ignore shutdown close error
      }
      this.listenClient = null;
    }
  }

  notifyLocal(sessionId: string): void {
    this.emitter.emit(`progress:${sessionId}`);
  }

  async notifyDb(db: DbClient, sessionId: string): Promise<void> {
    try {
      await db.$executeRaw`SELECT pg_notify(${NOTIFY_CHANNEL}, ${sessionId})`;
    } catch {
      // Best-effort cross-process notification
    }
  }

  waitForProgress(sessionId: string, timeoutMs: number): Promise<void> {
    const clamped = Math.max(1, timeoutMs);
    return new Promise((resolve) => {
      const eventName = `progress:${sessionId}`;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.emitter.off(eventName, onSignal);
        resolve();
      }, clamped);

      const onSignal = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };

      this.emitter.once(eventName, onSignal);
    });
  }
}

export const eventOrderer = {
  async ensureGapWaiters(
    tx: DbClient,
    sessionId: string,
    fromSeq: number,
    toSeqExclusive: number,
    gapTimeoutMs: number,
    now: Date,
  ): Promise<void> {
    if (fromSeq >= toSeqExclusive) return;

    const existingResponses = await tx.eventResponse.findMany({
      where: { sessionId, seq: { gte: fromSeq, lt: toSeqExclusive } },
      select: { seq: true },
    });
    const existingSkipped = await tx.skippedSeq.findMany({
      where: { sessionId, seq: { gte: fromSeq, lt: toSeqExclusive } },
      select: { seq: true },
    });
    const doneSet = new Set<number>([
      ...existingResponses.map((r) => r.seq),
      ...existingSkipped.map((s) => s.seq),
    ]);

    const deadlineAt = new Date(now.getTime() + gapTimeoutMs);
    const toCreate: Array<{ sessionId: string; seq: number; deadlineAt: Date }> = [];
    for (let s = fromSeq; s < toSeqExclusive; s += 1) {
      if (!doneSet.has(s)) {
        toCreate.push({ sessionId, seq: s, deadlineAt });
      }
    }

    if (toCreate.length > 0) {
      await tx.gapWaiter.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }
  },

  async markArrived(
    tx: DbClient,
    sessionId: string,
    seq: number,
    gapTimeoutMs: number,
    now: Date,
  ): Promise<void> {
    await tx.gapWaiter.upsert({
      where: { sessionId_seq: { sessionId, seq } },
      create: {
        sessionId,
        seq,
        arrived: true,
        deadlineAt: new Date(now.getTime() + gapTimeoutMs),
      },
      update: { arrived: true },
    });
  },

  async clearGapWaiter(tx: DbClient, sessionId: string, seq: number): Promise<void> {
    await tx.gapWaiter.deleteMany({
      where: { sessionId, seq },
    });
  },

  /**
   * Checks whether `targetSeq` can now run (or if missing slots < targetSeq have reached their gap timeout).
   * Arrived in-flight slots are protected for a brief grace window past deadline so a higher seq
   * never skips an event that is already present and waiting its turn.
   */
  async evaluateTurnOrExpireGaps(
    tx: DbClient,
    sessionId: string,
    currentNextSeq: number,
    targetSeq: number,
    gapTimeoutMs: number,
    now: Date,
  ): Promise<{ ready: boolean; nextSeq: number; waitMs: number }> {
    if (targetSeq <= currentNextSeq) {
      return { ready: true, nextSeq: currentNextSeq, waitMs: 0 };
    }

    await this.markArrived(tx, sessionId, targetSeq, gapTimeoutMs, now);
    await this.ensureGapWaiters(tx, sessionId, currentNextSeq, targetSeq, gapTimeoutMs, now);

    const [responses, skipped, waiters] = await Promise.all([
      tx.eventResponse.findMany({
        where: { sessionId, seq: { gte: currentNextSeq, lt: targetSeq } },
        select: { seq: true },
      }),
      tx.skippedSeq.findMany({
        where: { sessionId, seq: { gte: currentNextSeq, lt: targetSeq } },
        select: { seq: true },
      }),
      tx.gapWaiter.findMany({
        where: { sessionId, seq: { gte: currentNextSeq, lt: targetSeq } },
      }),
    ]);

    const doneSet = new Set<number>([
      ...responses.map((r) => r.seq),
      ...skipped.map((s) => s.seq),
    ]);
    const waiterMap = new Map<number, { deadlineAt: Date; arrived: boolean }>(
      waiters.map((w) => [w.seq, { deadlineAt: w.deadlineAt, arrived: w.arrived }]),
    );

    const newlyExpired: number[] = [];
    let earliestRemainingMs = Number.POSITIVE_INFINITY;

    for (let s = currentNextSeq; s < targetSeq; s += 1) {
      if (doneSet.has(s)) {
        continue;
      }
      const info = waiterMap.get(s);
      if (!info) {
        earliestRemainingMs = Math.min(earliestRemainingMs, gapTimeoutMs);
        continue;
      }
      // If arrived is true, give an extra 1500ms grace period for the arrived HTTP request to commit
      const effectiveDeadlineMs = info.deadlineAt.getTime() + (info.arrived ? 1500 : 0);
      const remaining = effectiveDeadlineMs - now.getTime();
      if (remaining <= 0) {
        newlyExpired.push(s);
      } else {
        earliestRemainingMs = Math.min(earliestRemainingMs, remaining);
      }
    }

    // Only advance past contiguous done/expired slots starting from currentNextSeq
    let cursor = currentNextSeq;
    const expiredSet = new Set(newlyExpired);
    const contiguousToSkip: number[] = [];

    while (cursor < targetSeq) {
      if (doneSet.has(cursor)) {
        cursor += 1;
      } else if (expiredSet.has(cursor)) {
        contiguousToSkip.push(cursor);
        cursor += 1;
      } else {
        break;
      }
    }

    if (contiguousToSkip.length > 0) {
      await tx.skippedSeq.createMany({
        data: contiguousToSkip.map((s) => ({ sessionId, seq: s })),
        skipDuplicates: true,
      });
      await tx.gapWaiter.deleteMany({
        where: { sessionId, seq: { in: contiguousToSkip } },
      });
    }

    if (cursor !== currentNextSeq) {
      await tx.session.update({
        where: { id: sessionId },
        data: { nextSeq: cursor },
      });
    }

    if (cursor >= targetSeq) {
      return { ready: true, nextSeq: cursor, waitMs: 0 };
    }

    const waitMs = Number.isFinite(earliestRemainingMs)
      ? Math.max(5, Math.min(earliestRemainingMs, 100))
      : 50;

    return { ready: false, nextSeq: cursor, waitMs };
  },
};
