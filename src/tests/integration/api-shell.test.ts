import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import type { DecideHandler } from '../../controllers/decide.controller.js';

describe('API shell (Phase 2)', () => {
  const mockHandler: DecideHandler = {
    async handleEvent(event) {
      if (event.type === 'TRANSFER') {
        return {
          statusCode: 200,
          body: {
            decision: 'APPROVE',
            reason_codes: ['NONE'],
            matched_rules: [],
            actions: [],
            balance_after: event.amount,
            explanation: 'Test echo',
          },
        };
      }
      return {
        statusCode: 200,
        body: {
          decision: 'ACK',
          reason_codes: ['NONE'],
          matched_rules: [],
          actions: [],
        },
      };
    },
  };

  const app = createApp(mockHandler);

  it('GET /health returns 200 {"status":"ok"}', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('POST /decide returns 400 MALFORMED_JSON for invalid JSON, empty body, or arrays', async () => {
    const badJson = await request(app)
      .post('/decide')
      .set('Content-Type', 'application/json')
      .send('{broken');
    expect(badJson.status).toBe(400);
    expect(badJson.body).toEqual({ error: 'MALFORMED_JSON' });

    const arrJson = await request(app)
      .post('/decide')
      .set('Content-Type', 'application/json')
      .send('[]');
    expect(arrJson.status).toBe(400);
    expect(arrJson.body).toEqual({ error: 'MALFORMED_JSON' });

    const empty = await request(app).post('/decide').send('');
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: 'MALFORMED_JSON' });
  });

  it('POST /decide preserves >53-bit integer JSON numbers without precision loss', async () => {
    const payload = JSON.stringify({
      session_id: 'S-1',
      seq: 2,
      type: 'TRANSFER',
      ts: '2026-12-10T23:20:00+06:00',
      received_at: '2026-12-10T23:20:03+06:00',
      customer: {
        id: 'C-1',
        segment: 'SALARIED',
        age_band: '26-35',
        account_age_days: 100,
        last_active_days: 1,
        avg_monthly_out: 1000,
        home_geo: 'Dhaka',
      },
      account_id: 'A-1',
      amount: 999,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: {
        account_id: 'X-1',
        bank: 'BRAC',
        name: 'Test',
        first_seen: null,
      },
    }).replace('"amount":999', '"amount":9007199254740997');

    const res = await request(app)
      .post('/decide')
      .set('Content-Type', 'application/json')
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.text).toContain('"balance_after":9007199254740997');
  });

  it('hides internal exceptions and never leaks stack traces', async () => {
    const failingApp = createApp({
      async handleEvent() {
        throw new Error('Secret DB connection string leaked here');
      },
    });
    const res = await request(failingApp)
      .post('/decide')
      .set('Content-Type', 'application/json')
      .send(
        JSON.stringify({
          session_id: 'S-1',
          seq: 2,
          type: 'SESSION_END',
          ts: '2026-12-10T23:30:00+06:00',
          received_at: '2026-12-10T23:30:00+06:00',
        }),
      );
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'INTERNAL_ERROR' });
    expect(res.text).not.toContain('Secret DB');
  });
});
