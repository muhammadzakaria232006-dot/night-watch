import fs from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { checkDatabaseReadiness, disconnectDatabase, getPrisma } from '../src/config/database.js';
import { getEnv } from '../src/config/env.js';
import { SessionProgressNotifier } from '../src/engine/event-orderer.js';
import { EventProcessor } from '../src/engine/event-processor.js';
import { parseJsonWithBigInt, stringifyJsonWithBigInt } from '../src/utils/json.js';

interface Night0Delivery {
  wave: string;
  block?: number;
  event: Record<string, unknown> & { session_id: string; seq: number; type: string };
  status: number;
  body: Record<string, unknown>;
}

interface Night0File {
  night: string;
  waves?: Array<{ kind: string; order: number[] }>;
  deliveries: Night0Delivery[];
}

function deepEqualWithBigInt(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    (typeof a === 'number' || typeof a === 'bigint') &&
    (typeof b === 'number' || typeof b === 'bigint')
  ) {
    return BigInt(a) === BigInt(b);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, idx) => deepEqualWithBigInt(item, b[idx]));
  }
  if (
    typeof a === 'object' &&
    a !== null &&
    typeof b === 'object' &&
    b !== null &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA);
    const keysB = Object.keys(objB);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => k in objB && deepEqualWithBigInt(objA[k], objB[k]));
  }
  return false;
}

function compareDeliveryResult(
  delivery: Night0Delivery,
  actualStatus: number,
  actualBody: Record<string, unknown>,
): string[] {
  const diffs: string[] = [];
  if (actualStatus !== delivery.status) {
    diffs.push(`status: expected ${delivery.status}, got ${actualStatus}`);
  }

  const expected = delivery.body;
  for (const field of ['decision', 'reason_codes', 'matched_rules', 'actions', 'balance_after', 'facts']) {
    if (field in expected) {
      if (!deepEqualWithBigInt(actualBody[field], expected[field])) {
        diffs.push(
          `${field}: expected ${stringifyJsonWithBigInt(expected[field])}, got ${stringifyJsonWithBigInt(actualBody[field])}`,
        );
      }
    }
  }

  if ('explanation' in expected) {
    if (typeof actualBody.explanation !== 'string' || actualBody.explanation.length === 0) {
      diffs.push('explanation: expected non-empty string on money event');
    }
  }

  return diffs;
}

async function postDecide(
  baseUrl: string,
  eventObj: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}/decide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: stringifyJsonWithBigInt(eventObj),
  });
  const text = await res.text();
  const body = parseJsonWithBigInt(text) as Record<string, unknown>;
  return { status: res.status, body };
}

async function main(): Promise<void> {
  const fixturePath = path.resolve(process.cwd(), 'src/tests/fixtures/Night_Watch_Night_0.json');
  const rawContent = await fs.readFile(fixturePath, 'utf8');
  const night0 = parseJsonWithBigInt(rawContent) as Night0File;

  let baseUrl = process.env.NIGHT_WATCH_URL?.replace(/\/+$/, '');
  let server: http.Server | null = null;
  let notifier: SessionProgressNotifier | null = null;

  try {
    if (!baseUrl) {
      let dbUrl: string;
      try {
        dbUrl = getEnv().DATABASE_URL;
      } catch {
        console.error(
          'Missing DATABASE_URL (and NIGHT_WATCH_URL is not set). Configure .env/.env.local and run Prisma migrations first.',
        );
        process.exit(1);
      }

      const dbReady = await checkDatabaseReadiness();
      if (!dbReady) {
        console.error('Database is unreachable. Verify DATABASE_URL and PostgreSQL service status.');
        process.exit(1);
      }

      const prisma = getPrisma();
      const sessionIds = [...new Set(night0.deliveries.map((d) => d.event.session_id))];
      await prisma.session.deleteMany({ where: { id: { in: sessionIds } } });

      notifier = new SessionProgressNotifier();
      await notifier.start(dbUrl);
      const processor = new EventProcessor(prisma, notifier);
      const app = createApp(processor);

      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server!.address();
          if (typeof addr === 'object' && addr !== null) {
            baseUrl = `http://127.0.0.1:${addr.port}`;
          }
          resolve();
        });
      });
    }

    const healthRes = await fetch(`${baseUrl}/health`);
    const healthBody = await healthRes.json();
    if (healthRes.status !== 200 || (healthBody as { status?: string }).status !== 'ok') {
      throw new Error(`GET /health failed: ${healthRes.status} ${JSON.stringify(healthBody)}`);
    }
    console.log(`Health check OK at ${baseUrl}`);

    // Group deliveries into sequential steps and out-of-order waves
    const bySeq = new Map<number, Night0Delivery>();
    for (const d of night0.deliveries) {
      bySeq.set(d.event.seq, d);
    }

    const handledSeqs = new Set<number>();
    const waveMap = new Map<number, number[]>();
    for (const d of night0.deliveries) {
      if (d.wave === 'ooo' && !handledSeqs.has(d.event.seq)) {
        const blockWave = night0.waves?.[d.block ?? 0];
        if (blockWave) {
          waveMap.set(d.event.seq, blockWave.order);
          for (const s of blockWave.order) handledSeqs.add(s);
        }
      }
    }

    let failures = 0;
    const processedWaveTrigger = new Set<number>();

    for (const delivery of night0.deliveries) {
      const seq = delivery.event.seq;
      if (delivery.wave === 'ooo') {
        if (processedWaveTrigger.has(seq)) {
          continue;
        }
        const order = waveMap.get(seq) ?? [seq];
        for (const s of order) processedWaveTrigger.add(s);

        // Send wave events concurrently with 25ms stagger
        const promises = order.map(async (waveSeq, idx) => {
          if (idx > 0) {
            await new Promise((r) => setTimeout(r, 25 * idx));
          }
          const d = bySeq.get(waveSeq)!;
          const res = await postDecide(baseUrl!, d.event);
          return { d, res };
        });

        const results = await Promise.all(promises);
        for (const { d, res } of results) {
          const diffs = compareDeliveryResult(d, res.status, res.body);
          if (diffs.length > 0) {
            failures += 1;
            console.error(`FAIL seq=${d.event.seq} (${d.event.type}):\n  - ${diffs.join('\n  - ')}`);
          } else {
            console.log(`PASS seq=${d.event.seq} (${d.event.type}) [ooo wave]`);
          }
        }
      } else {
        const res = await postDecide(baseUrl!, delivery.event);
        const diffs = compareDeliveryResult(delivery, res.status, res.body);
        if (diffs.length > 0) {
          failures += 1;
          console.error(
            `FAIL seq=${delivery.event.seq} (${delivery.event.type}):\n  - ${diffs.join('\n  - ')}`,
          );
        } else {
          console.log(`PASS seq=${delivery.event.seq} (${delivery.event.type})`);
        }
      }
    }

    if (failures > 0) {
      console.error(`Night 0 comparison failed with ${failures} mismatched delivery/deliveries.`);
      process.exitCode = 1;
    } else {
      console.log(`All ${night0.deliveries.length} Night 0 (${night0.night}) deliveries matched!`);
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (notifier) {
      await notifier.stop();
    }
    await disconnectDatabase();
  }
}

void main();
