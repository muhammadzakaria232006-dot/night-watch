import { describe, expect, it, vi } from 'vitest';
import { eventOrderer, SessionProgressNotifier } from '../../engine/event-orderer.js';
import { buildCanonicalPayloadInfo, idempotencyManager } from '../../engine/idempotency-manager.js';
import { sessionManager, sharedRulesetCache } from '../../engine/session-manager.js';
import type { DbClient } from '../../repositories/db-types.js';
import type { RulesUpdateEvent, SessionStartEvent } from '../../types/events.js';
import { parseDhakaTimestampMs } from '../../utils/date-time.js';
import { ApiError } from '../../utils/errors.js';

describe('idempotency manager & canonical payload', () => {
  it('treats reordered keys as identical and different values as PAYLOAD_MISMATCH', async () => {
    const p1 = buildCanonicalPayloadInfo({ b: 2, a: { y: 1, x: 'hi' } });
    const p2 = buildCanonicalPayloadInfo({ a: { x: 'hi', y: 1 }, b: 2 });
    const p3 = buildCanonicalPayloadInfo({ a: { x: 'hi', y: 2 }, b: 2 });

    expect(p1.canonicalPayload).toBe(p2.canonicalPayload);
    expect(p1.payloadHash).toBe(p2.payloadHash);

    const storedRecord = {
      id: 'resp-1',
      sessionId: 'S-1',
      seq: 2,
      payloadHash: p1.payloadHash,
      canonicalPayload: p1.canonicalPayload,
      statusCode: 200,
      responseBody: '{"decision":"APPROVE","reason_codes":["NONE"],"matched_rules":[],"actions":[],"balance_after":50000,"explanation":"ok"}',
      createdAt: new Date(),
    };

    const fakeDb = {
      eventResponse: {
        findUnique: vi.fn().mockResolvedValue(storedRecord),
      },
    } as unknown as DbClient;

    const replay = await idempotencyManager.checkStoredResponse(fakeDb, 'S-1', 2, p2);
    expect(replay?.statusCode).toBe(200);
    expect(replay?.body).toMatchObject({ decision: 'APPROVE', balance_after: 50000 });

    await expect(idempotencyManager.checkStoredResponse(fakeDb, 'S-1', 2, p3)).rejects.toMatchObject({
      statusCode: 409,
      errorCode: 'PAYLOAD_MISMATCH',
    } satisfies Partial<ApiError>);
  });
});

describe('session manager 422 compilation failure semantics', () => {
  it('creates session with empty rules on failed SESSION_START and preserves prior ruleset on failed RULES_UPDATE', async () => {
    sharedRulesetCache.clear();
    const createdSessions: unknown[] = [];
    const updatedSessions: unknown[] = [];
    const savedResponses: unknown[] = [];
    const createdRulesets: unknown[] = [];

    const fakeTx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      session: {
        create: vi.fn(async (arg: { data: unknown }) => {
          createdSessions.push(arg.data);
          return arg.data;
        }),
        update: vi.fn(async (arg: { data: unknown }) => {
          updatedSessions.push(arg.data);
          return arg.data;
        }),
      },
      account: {
        createMany: vi.fn(async () => ({ count: 1 })),
      },
      ruleset: {
        create: vi.fn(async (arg: { data: unknown }) => {
          createdRulesets.push(arg.data);
          return { id: 'rs-1' };
        }),
      },
      event: {
        create: vi.fn(async () => ({})),
      },
      eventResponse: {
        create: vi.fn(async (arg: { data: unknown }) => {
          savedResponses.push(arg.data);
          return arg.data;
        }),
      },
    } as unknown as DbClient;

    const badSessionStart: SessionStartEvent = {
      session_id: 'S-FAIL',
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:30:00+06:00',
      received_at: '2026-12-10T22:30:00+06:00',
      tsMs: parseDhakaTimestampMs('2026-12-10T22:30:00+06:00')!,
      config: {
        night_start: '2026-12-10T22:30:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 5,
        gap_timeout_ms: 1500,
        accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 10000n }],
        rules: {
          version: 'R-BAD',
          default: { decision: 'HOLD', reason: 'MULE_ACTIVITY' },
          rules: [{ id: 'R-1', priority: 1, enabled: true, text: 'gibberish unparseable rule' }],
        },
      },
    };

    const pInfo = buildCanonicalPayloadInfo(badSessionStart);
    const startRes = await sessionManager.handleSessionStart(fakeTx, badSessionStart, pInfo);

    expect(startRes).toEqual({ statusCode: 422, body: { error: 'COMPILATION_FAILED' } });
    expect(createdSessions).toHaveLength(1);
    expect(createdRulesets).toHaveLength(1);
    const cached = sharedRulesetCache.get('rs-1');
    expect(cached?.rules).toEqual([]);
    expect(cached?.default).toEqual({ decision: 'HOLD', reason: 'MULE_ACTIVITY' });

    const badUpdate: RulesUpdateEvent = {
      session_id: 'S-FAIL',
      seq: 2,
      type: 'RULES_UPDATE',
      ts: '2026-12-10T22:35:00+06:00',
      received_at: '2026-12-10T22:35:00+06:00',
      tsMs: parseDhakaTimestampMs('2026-12-10T22:35:00+06:00')!,
      rules: {
        version: 'R-BAD-2',
        default: { decision: 'DECLINE', reason: 'CARD_TESTING' },
        rules: [{ id: 'R-2', priority: 1, enabled: true, text: 'cannot parse this either' }],
      },
    };

    const updRes = await sessionManager.handleRulesUpdate(
      fakeTx,
      badUpdate,
      buildCanonicalPayloadInfo(badUpdate),
    );
    expect(updRes).toEqual({ statusCode: 422, body: { error: 'COMPILATION_FAILED' } });
    // activeRulesetId was NOT overwritten on failed RULES_UPDATE; only nextSeq advanced to 3!
    expect(updatedSessions[updatedSessions.length - 1]).toEqual({ nextSeq: 3 });
  });
});

describe('event orderer & progress notifier', () => {
  it('skips expired unarrived slots while protecting arrived waiting slots', async () => {
    const skippedInserts: number[] = [];
    const now = new Date('2026-12-10T17:00:02.000Z');
    const expiredDeadline = new Date('2026-12-10T17:00:01.500Z');

    const fakeTx = {
      gapWaiter: {
        upsert: vi.fn(async () => ({})),
        createMany: vi.fn(async () => ({ count: 0 })),
        deleteMany: vi.fn(async () => ({ count: 1 })),
        findMany: vi.fn(async () => [
          { sessionId: 'S-1', seq: 3, arrived: false, deadlineAt: expiredDeadline },
          { sessionId: 'S-1', seq: 4, arrived: true, deadlineAt: expiredDeadline },
        ]),
      },
      eventResponse: {
        findMany: vi.fn(async () => []),
      },
      skippedSeq: {
        findMany: vi.fn(async () => []),
        createMany: vi.fn(async (arg: { data: Array<{ seq: number }> }) => {
          for (const d of arg.data) skippedInserts.push(d.seq);
          return { count: arg.data.length };
        }),
      },
      session: {
        update: vi.fn(async () => ({})),
      },
    } as unknown as DbClient;

    // seq=5 checks while seq=3 is unarrived & expired, and seq=4 IS arrived & waiting
    const res = await eventOrderer.evaluateTurnOrExpireGaps(fakeTx, 'S-1', 3, 5, 1500, now);
    expect(skippedInserts).toEqual([3]);
    expect(res.ready).toBe(false);
    expect(res.nextSeq).toBe(4);
  });

  it('wakes local waiters immediately upon session progress notification', async () => {
    const notifier = new SessionProgressNotifier();
    const start = Date.now();
    setTimeout(() => notifier.notifyLocal('S-FAST'), 20);
    await notifier.waitForProgress('S-FAST', 1500);
    expect(Date.now() - start).toBeLessThan(200);
  });
});
