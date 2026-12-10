import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { SessionProgressNotifier } from '../../engine/event-orderer.js';
import { EventProcessor } from '../../engine/event-processor.js';
import { sharedRulesetCache } from '../../engine/session-manager.js';
import { InMemoryPrismaHarness } from '../helpers/in-memory-prisma.js';

function createTestServer() {
  const harness = new InMemoryPrismaHarness();
  const prisma = harness.asPrismaClient();
  const notifier = new SessionProgressNotifier();
  const processor = new EventProcessor(prisma, notifier);
  const app = createApp(processor);
  return { harness, prisma, notifier, processor, app };
}

function makeStart(sessionId: string, balance = 80000, gapTimeoutMs = 150, holdCap = 5, rules: unknown[] = []) {
  return {
    session_id: sessionId,
    seq: 1,
    type: 'SESSION_START',
    ts: '2026-12-10T22:30:00+06:00',
    received_at: '2026-12-10T22:30:00+06:00',
    config: {
      night_start: '2026-12-10T22:30:00+06:00',
      night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: holdCap,
      gap_timeout_ms: gapTimeoutMs,
      accounts: [
        { account_id: 'A-1', customer_id: 'C-1', balance },
        { account_id: 'A-2', customer_id: 'C-2', balance: 10000 },
      ],
      rules: {
        version: 'R-1',
        default: { decision: 'APPROVE', reason: 'NONE' },
        rules,
      },
    },
  };
}

function makeTransfer(sessionId: string, seq: number, amount = 10000, accountId = 'A-1') {
  return {
    session_id: sessionId,
    seq,
    type: 'TRANSFER',
    ts: `2026-12-10T23:${String(seq).padStart(2, '0')}:00+06:00`,
    received_at: `2026-12-10T23:${String(seq).padStart(2, '0')}:01+06:00`,
    customer: {
      id: accountId === 'A-1' ? 'C-1' : 'C-2',
      segment: 'SALARIED',
      age_band: '26-35',
      account_age_days: 500,
      last_active_days: 1,
      avg_monthly_out: 30000,
      home_geo: 'Dhaka',
    },
    account_id: accountId,
    amount,
    rail: 'NPSB',
    device_id: 'D-1',
    geo: 'Dhaka',
    counterparty: {
      account_id: 'X-1',
      bank: 'BRAC',
      name: 'Merchant',
      first_seen: null,
    },
  };
}

describe('end-to-end Night 0, ordering, idempotency, isolation, and concurrency', () => {
  it('passes full Night_Watch_Night_0.json replay including concurrent [4, 3] out-of-order wave', async () => {
    const fixturePath = path.resolve(process.cwd(), 'src/tests/fixtures/Night_Watch_Night_0.json');
    const night0 = JSON.parse(await fs.readFile(fixturePath, 'utf8')) as {
      deliveries: Array<{ wave: string; event: { seq: number }; status: number; body: Record<string, unknown> }>;
    };

    const { app } = createTestServer();
    const bySeq = new Map(night0.deliveries.map((d) => [d.event.seq, d]));

    // seq 1, 2
    for (const seq of [1, 2]) {
      const d = bySeq.get(seq)!;
      const res = await request(app).post('/decide').send(d.event);
      expect(res.status).toBe(d.status);
      expect(res.body).toEqual(d.body);
    }

    // out-of-order wave [4, 3] sent with 30ms stagger
    const d4 = bySeq.get(4)!;
    const d3 = bySeq.get(3)!;
    const p4 = request(app).post('/decide').send(d4.event);
    await new Promise((r) => setTimeout(r, 30));
    const p3 = request(app).post('/decide').send(d3.event);
    const [r4, r3] = await Promise.all([p4, p3]);
    expect(r4.status).toBe(d4.status);
    expect(r4.body).toEqual(d4.body);
    expect(r3.status).toBe(d3.status);
    expect(r3.body).toEqual(d3.body);

    // seq 5, 6, 7
    for (const seq of [5, 6, 7]) {
      const d = bySeq.get(seq)!;
      const res = await request(app).post('/decide').send(d.event);
      expect(res.status).toBe(d.status);
      expect(res.body.decision).toBe(d.body.decision);
      expect(res.body.reason_codes).toEqual(d.body.reason_codes);
      expect(res.body.matched_rules).toEqual(d.body.matched_rules);
      expect(res.body.actions).toEqual(d.body.actions);
      if ('balance_after' in d.body) expect(res.body.balance_after).toBe(d.body.balance_after);
      if ('facts' in d.body) expect(res.body.facts).toEqual(d.body.facts);
      if ('explanation' in d.body) expect(typeof res.body.explanation).toBe('string');
    }
  });

  it('handles missing slot gap timeout -> STALE_SEQ, duplicate replay across RULES_UPDATE, and PAYLOAD_MISMATCH', async () => {
    const { app, prisma } = createTestServer();
    await request(app).post('/decide').send(makeStart('S-GAP', 50000, 120));

    // Drop seq=2, send seq=3 -> waits ~120ms, skips seq=2, processes seq=3
    const t3 = makeTransfer('S-GAP', 3, 5000);
    const res3 = await request(app).post('/decide').send(t3);
    expect(res3.status).toBe(200);
    expect(res3.body.balance_after).toBe(45000);

    // Late copy of seq=2 arrives -> 409 STALE_SEQ
    const late2 = await request(app).post('/decide').send(makeTransfer('S-GAP', 2, 5000));
    expect(late2.status).toBe(409);
    expect(late2.body).toEqual({ error: 'STALE_SEQ' });

    // Rules update at seq=4 changes ruleset to DECLINE everything
    const rUpdate = await request(app).post('/decide').send({
      session_id: 'S-GAP',
      seq: 4,
      type: 'RULES_UPDATE',
      ts: '2026-12-10T23:04:00+06:00',
      received_at: '2026-12-10T23:04:00+06:00',
      rules: {
        version: 'R-STRICT',
        default: { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER' },
        rules: [],
      },
    });
    expect(rUpdate.status).toBe(200);

    // Duplicate of seq=3 after RULES_UPDATE & simulated server restart (clear cache + fresh processor)
    sharedRulesetCache.clear();
    const freshApp = createApp(new EventProcessor(prisma, new SessionProgressNotifier()));
    const dup3 = await request(freshApp).post('/decide').send(t3);
    expect(dup3.status).toBe(200);
    expect(dup3.body).toEqual(res3.body);

    // Same seq=3 with different amount -> 409 PAYLOAD_MISMATCH
    const mismatch3 = await request(freshApp).post('/decide').send(makeTransfer('S-GAP', 3, 9999));
    expect(mismatch3.status).toBe(409);
    expect(mismatch3.body).toEqual({ error: 'PAYLOAD_MISMATCH' });
  });

  it('prevents overdraft under 30 concurrent withdrawals and isolates simultaneous nights', async () => {
    const { app } = createTestServer();
    await request(app).post('/decide').send(makeStart('S-RUSH-1', 100000, 150));
    await request(app).post('/decide').send(makeStart('S-RUSH-2', 50000, 150));

    // Fire 30 concurrent transfers of 10000 Taka each on S-RUSH-1 (balance = 100000 -> exactly 10 should APPROVE, 20 INSUFFICIENT_FUNDS)
    const burst = Array.from({ length: 30 }, (_, idx) =>
      request(app).post('/decide').send(makeTransfer('S-RUSH-1', idx + 2, 10000)),
    );
    const otherSession = request(app).post('/decide').send(makeTransfer('S-RUSH-2', 2, 20000));

    const [burstResults, otherRes] = await Promise.all([Promise.all(burst), otherSession]);

    const approvedCount = burstResults.filter((r) => r.body.decision === 'APPROVE').length;
    const declinedCount = burstResults.filter(
      (r) => r.body.decision === 'DECLINE' && r.body.reason_codes[0] === 'INSUFFICIENT_FUNDS',
    ).length;

    expect(approvedCount).toBe(10);
    expect(declinedCount).toBe(20);
    expect(otherRes.status).toBe(200);
    expect(otherRes.body.decision).toBe('APPROVE');
    expect(otherRes.body.balance_after).toBe(30000);
  });

  it('returns 400 UNKNOWN_SESSION and UNKNOWN_ACCOUNT without consuming seq', async () => {
    const { app } = createTestServer();
    const unknownSess = await request(app).post('/decide').send(makeTransfer('NO-SUCH-SESSION', 2, 1000));
    expect(unknownSess.status).toBe(400);
    expect(unknownSess.body).toEqual({ error: 'UNKNOWN_SESSION' });

    await request(app).post('/decide').send(makeStart('S-VAL', 20000, 150));
    const badAcc = await request(app).post('/decide').send(makeTransfer('S-VAL', 2, 1000, 'A-999'));
    expect(badAcc.status).toBe(400);
    expect(badAcc.body).toEqual({ error: 'UNKNOWN_ACCOUNT' });

    // Valid seq=2 still works afterwards because 400 did not consume seq!
    const valid2 = await request(app).post('/decide').send(makeTransfer('S-VAL', 2, 5000, 'A-1'));
    expect(valid2.status).toBe(200);
    expect(valid2.body.balance_after).toBe(15000);
  });
});
