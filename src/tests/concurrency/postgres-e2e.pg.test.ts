import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { checkDatabaseReadiness, disconnectDatabase, getPrisma } from '../../config/database.js';
import { getEnv } from '../../config/env.js';
import { SessionProgressNotifier } from '../../engine/event-orderer.js';
import { EventProcessor } from '../../engine/event-processor.js';
import { sharedRulesetCache } from '../../engine/session-manager.js';

describe('PostgreSQL concurrency, Night 0, and persistence tests', () => {
  const createdSessions: string[] = [];
  let notifier: SessionProgressNotifier;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    const env = getEnv();
    const ready = await checkDatabaseReadiness();
    if (!ready) {
      throw new Error('PostgreSQL is not reachable. Configure .env/.env.local and run Prisma migrations before test:db.');
    }
    const prisma = getPrisma();
    notifier = new SessionProgressNotifier();
    await notifier.start(env.DATABASE_URL);
    app = createApp(new EventProcessor(prisma, notifier));
  });

  afterAll(async () => {
    const prisma = getPrisma();
    if (createdSessions.length > 0) {
      await prisma.session.deleteMany({ where: { id: { in: createdSessions } } });
    }
    await notifier.stop();
    await disconnectDatabase();
  });

  it('executes Night 0 against PostgreSQL with [4, 3] wave and cache-cleared replay', async () => {
    const fixturePath = path.resolve(process.cwd(), 'src/tests/fixtures/Night_Watch_Night_0.json');
    const night0 = JSON.parse(await fs.readFile(fixturePath, 'utf8')) as {
      deliveries: Array<{ event: Record<string, unknown> & { seq: number; session_id: string }; status: number; body: Record<string, unknown> }>;
    };

    const sid = `PG-N0-${Date.now()}`;
    createdSessions.push(sid);
    const deliveries = night0.deliveries.map((d) => ({
      ...d,
      event: { ...d.event, session_id: sid },
    }));
    const bySeq = new Map(deliveries.map((d) => [d.event.seq, d]));

    for (const seq of [1, 2]) {
      const d = bySeq.get(seq)!;
      const res = await request(app).post('/decide').send(d.event);
      expect(res.status).toBe(d.status);
      expect(res.body).toEqual(d.body);
    }

    const d4 = bySeq.get(4)!;
    const d3 = bySeq.get(3)!;
    const p4 = request(app).post('/decide').send(d4.event);
    await new Promise((r) => setTimeout(r, 30));
    const p3 = request(app).post('/decide').send(d3.event);
    const [r4, r3] = await Promise.all([p4, p3]);
    expect(r4.status).toBe(d4.status);
    expect(r3.status).toBe(d3.status);

    for (const seq of [5, 6, 7]) {
      const d = bySeq.get(seq)!;
      if (seq === 6) sharedRulesetCache.clear();
      const res = await request(app).post('/decide').send(d.event);
      expect(res.status).toBe(d.status);
      expect(res.body.decision).toBe(d.body.decision);
      if ('balance_after' in d.body) expect(res.body.balance_after).toBe(d.body.balance_after);
      if ('facts' in d.body) expect(res.body.facts).toEqual(d.body.facts);
    }
  });

  it('prevents overdraft under 30 concurrent PostgreSQL transactions', async () => {
    const sid = `PG-BURST-${Date.now()}`;
    createdSessions.push(sid);

    await request(app).post('/decide').send({
      session_id: sid,
      seq: 1,
      type: 'SESSION_START',
      ts: '2026-12-10T22:30:00+06:00',
      received_at: '2026-12-10T22:30:00+06:00',
      config: {
        night_start: '2026-12-10T22:30:00+06:00',
        night_end: '2026-12-11T04:00:00+06:00',
        hold_capacity_per_hour: 5,
        gap_timeout_ms: 1500,
        accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 50000 }],
        rules: { version: 'R-1', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
      },
    });

    const requests = Array.from({ length: 30 }, (_, idx) =>
      request(app).post('/decide').send({
        session_id: sid,
        seq: idx + 2,
        type: 'TRANSFER',
        ts: `2026-12-10T23:${String(idx + 2).padStart(2, '0')}:00+06:00`,
        received_at: `2026-12-10T23:${String(idx + 2).padStart(2, '0')}:01+06:00`,
        customer: {
          id: 'C-1',
          segment: 'SALARIED',
          age_band: '26-35',
          account_age_days: 500,
          last_active_days: 1,
          avg_monthly_out: 30000,
          home_geo: 'Dhaka',
        },
        account_id: 'A-1',
        amount: 10000,
        rail: 'NPSB',
        device_id: 'D-1',
        geo: 'Dhaka',
        counterparty: { account_id: 'X-1', bank: 'BRAC', name: 'P', first_seen: null },
      }),
    );

    const results = await Promise.all(requests);
    expect(results.filter((r) => r.body.decision === 'APPROVE')).toHaveLength(5);
    expect(
      results.filter(
        (r) => r.body.decision === 'DECLINE' && r.body.reason_codes[0] === 'INSUFFICIENT_FUNDS',
      ),
    ).toHaveLength(25);
  });
});
