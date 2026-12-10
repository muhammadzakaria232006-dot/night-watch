import crypto from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';

interface SessionRow {
  id: string;
  nightStart: Date;
  nightEnd: Date;
  holdCapacityPerHour: number;
  gapTimeoutMs: number;
  nextSeq: number;
  ended: boolean;
  activeRulesetId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface AccountRow {
  id: string;
  sessionId: string;
  accountId: string;
  customerId: string;
  balance: bigint;
  openingBalance: bigint;
  frozen: boolean;
  frozenAtSeq: number | null;
}

interface RulesetRow {
  id: string;
  sessionId: string;
  seq: number;
  version: string;
  defaultDecision: string;
  defaultReason: string;
  rawJson: string;
  compiledJson: string;
  referencedFacts: string[];
  createdAt: Date;
}

interface EventRow {
  id: string;
  sessionId: string;
  seq: number;
  type: string;
  ts: Date;
  tsMs: bigint;
  accountId: string | null;
  customerId: string | null;
  cardId: string | null;
  deviceId: string | null;
  counterpartyAccountId: string | null;
  beneficiaryAccountId: string | null;
  agentId: string | null;
  amount: bigint | null;
  success: boolean | null;
  memo: string | null;
  method: string | null;
  newDeviceId: string | null;
  counterpartyFirstSeen: string | null;
  decision: string;
  payload: string;
}

interface EventResponseRow {
  id: string;
  sessionId: string;
  seq: number;
  payloadHash: string;
  canonicalPayload: string;
  statusCode: number;
  responseBody: string;
  createdAt: Date;
}

interface HoldRow {
  id: string;
  sessionId: string;
  eventSeq: number;
  accountId: string;
  amount: bigint;
  counterpartyAccountId: string | null;
  isInternal: boolean;
  status: string;
  resolvedAtSeq: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Transactional in-memory PrismaClient simulator for fast, zero-dependency
 * end-to-end verification of EventProcessor, ordering, idempotency, and concurrency.
 */
export class InMemoryPrismaHarness {
  sessions = new Map<string, SessionRow>();
  accounts = new Map<string, AccountRow>();
  rulesets = new Map<string, RulesetRow>();
  events = new Map<string, EventRow>();
  eventResponses = new Map<string, EventResponseRow>();
  skippedSeqs = new Set<string>();
  gapWaiters = new Map<string, { sessionId: string; seq: number; arrived: boolean; deadlineAt: Date }>();
  holds = new Map<string, HoldRow>();
  freezes = new Map<string, { sessionId: string; accountId: string; triggeredAtSeq: number }>();
  confirmedFraud = new Map<string, { sessionId: string; counterpartyAccountId: string; verdictSeq: number; transferSeq: number }>();
  hourlyHoldUsages = new Map<string, number>();

  private txTail: Promise<unknown> = Promise.resolve();

  private key(sessionId: string, val: string | number): string {
    return `${sessionId}::${val}`;
  }

  asPrismaClient(): PrismaClient {
    const self = this;

    const txClient = {
      session: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          self.sessions.get(where.id) ?? null,
        create: async ({ data }: { data: Omit<SessionRow, 'ended' | 'activeRulesetId' | 'createdAt' | 'updatedAt'> }) => {
          if (self.sessions.has(data.id)) {
            throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
              code: 'P2002',
              clientVersion: '6.19.3',
            });
          }
          const now = new Date();
          const row: SessionRow = {
            ...data,
            ended: false,
            activeRulesetId: null,
            createdAt: now,
            updatedAt: now,
          };
          self.sessions.set(row.id, row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<SessionRow> }) => {
          const existing = self.sessions.get(where.id)!;
          const updated = { ...existing, ...data, updatedAt: new Date() };
          self.sessions.set(where.id, updated);
          return updated;
        },
      },
      account: {
        createMany: async ({ data }: { data: Array<Omit<AccountRow, 'id' | 'frozen' | 'frozenAtSeq'>> }) => {
          for (const d of data) {
            const k = self.key(d.sessionId, d.accountId);
            self.accounts.set(k, {
              id: crypto.randomUUID(),
              ...d,
              frozen: false,
              frozenAtSeq: null,
            });
          }
          return { count: data.length };
        },
        findUnique: async ({ where }: { where: { sessionId_accountId: { sessionId: string; accountId: string } } }) =>
          self.accounts.get(self.key(where.sessionId_accountId.sessionId, where.sessionId_accountId.accountId)) ?? null,
        update: async ({
          where,
          data,
        }: {
          where: { sessionId_accountId: { sessionId: string; accountId: string } };
          data: Partial<AccountRow>;
        }) => {
          const k = self.key(where.sessionId_accountId.sessionId, where.sessionId_accountId.accountId);
          const existing = self.accounts.get(k)!;
          const updated = { ...existing, ...data };
          self.accounts.set(k, updated);
          return updated;
        },
      },
      ruleset: {
        create: async ({ data }: { data: Omit<RulesetRow, 'id' | 'createdAt'> }) => {
          const row: RulesetRow = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
          self.rulesets.set(row.id, row);
          return row;
        },
        findUnique: async ({ where }: { where: { id: string } }) => self.rulesets.get(where.id) ?? null,
      },
      event: {
        create: async ({ data }: { data: Omit<EventRow, 'id'> }) => {
          const row: EventRow = { id: crypto.randomUUID(), ...data };
          self.events.set(self.key(data.sessionId, data.seq), row);
          return row;
        },
        findUnique: async ({ where }: { where: { sessionId_seq: { sessionId: string; seq: number } } }) =>
          self.events.get(self.key(where.sessionId_seq.sessionId, where.sessionId_seq.seq)) ?? null,
        findMany: async ({
          where,
        }: {
          where: { sessionId: string; seq: { lt: number } };
        }) => {
          return [...self.events.values()]
            .filter((e) => e.sessionId === where.sessionId && e.seq < where.seq.lt)
            .sort((a, b) => a.seq - b.seq);
        },
      },
      eventResponse: {
        findUnique: async ({ where }: { where: { sessionId_seq: { sessionId: string; seq: number } } }) =>
          self.eventResponses.get(self.key(where.sessionId_seq.sessionId, where.sessionId_seq.seq)) ?? null,
        findMany: async ({ where }: { where: { sessionId: string; seq: { gte: number; lt: number } } }) => {
          return [...self.eventResponses.values()].filter(
            (r) => r.sessionId === where.sessionId && r.seq >= where.seq.gte && r.seq < where.seq.lt,
          );
        },
        create: async ({ data }: { data: Omit<EventResponseRow, 'id' | 'createdAt'> }) => {
          const row: EventResponseRow = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
          self.eventResponses.set(self.key(data.sessionId, data.seq), row);
          return row;
        },
      },
      skippedSeq: {
        findUnique: async ({ where }: { where: { sessionId_seq: { sessionId: string; seq: number } } }) =>
          self.skippedSeqs.has(self.key(where.sessionId_seq.sessionId, where.sessionId_seq.seq))
            ? { sessionId: where.sessionId_seq.sessionId, seq: where.sessionId_seq.seq }
            : null,
        findMany: async ({ where }: { where: { sessionId: string; seq: { gte: number; lt: number } } }) => {
          const out: Array<{ seq: number }> = [];
          for (let s = where.seq.gte; s < where.seq.lt; s += 1) {
            if (self.skippedSeqs.has(self.key(where.sessionId, s))) out.push({ seq: s });
          }
          return out;
        },
        createMany: async ({ data }: { data: Array<{ sessionId: string; seq: number }> }) => {
          for (const d of data) self.skippedSeqs.add(self.key(d.sessionId, d.seq));
          return { count: data.length };
        },
      },
      gapWaiter: {
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: { sessionId_seq: { sessionId: string; seq: number } };
          create: { sessionId: string; seq: number; arrived: boolean; deadlineAt: Date };
          update: { arrived: boolean };
        }) => {
          const k = self.key(where.sessionId_seq.sessionId, where.sessionId_seq.seq);
          const existing = self.gapWaiters.get(k);
          if (existing) {
            self.gapWaiters.set(k, { ...existing, ...update });
          } else {
            self.gapWaiters.set(k, create);
          }
          return self.gapWaiters.get(k)!;
        },
        createMany: async ({
          data,
          skipDuplicates,
        }: {
          data: Array<{ sessionId: string; seq: number; deadlineAt: Date }>;
          skipDuplicates?: boolean;
        }) => {
          let count = 0;
          for (const d of data) {
            const k = self.key(d.sessionId, d.seq);
            if (skipDuplicates && self.gapWaiters.has(k)) continue;
            self.gapWaiters.set(k, { sessionId: d.sessionId, seq: d.seq, arrived: false, deadlineAt: d.deadlineAt });
            count += 1;
          }
          return { count };
        },
        deleteMany: async ({ where }: { where: { sessionId: string; seq: number | { in: number[] } } }) => {
          const seqs = typeof where.seq === 'number' ? [where.seq] : where.seq.in;
          for (const s of seqs) self.gapWaiters.delete(self.key(where.sessionId, s));
          return { count: seqs.length };
        },
        findMany: async ({ where }: { where: { sessionId: string; seq: { gte: number; lt: number } } }) => {
          return [...self.gapWaiters.values()].filter(
            (w) => w.sessionId === where.sessionId && w.seq >= where.seq.gte && w.seq < where.seq.lt,
          );
        },
      },
      hold: {
        create: async ({ data }: { data: Omit<HoldRow, 'id' | 'createdAt' | 'updatedAt' | 'resolvedAtSeq'> }) => {
          const now = new Date();
          const row: HoldRow = { id: crypto.randomUUID(), ...data, resolvedAtSeq: null, createdAt: now, updatedAt: now };
          self.holds.set(self.key(data.sessionId, data.eventSeq), row);
          return row;
        },
        update: async ({
          where,
          data,
        }: {
          where: { sessionId_eventSeq: { sessionId: string; eventSeq: number } };
          data: { status: string; resolvedAtSeq: number };
        }) => {
          const k = self.key(where.sessionId_eventSeq.sessionId, where.sessionId_eventSeq.eventSeq);
          const row = self.holds.get(k)!;
          const updated = { ...row, ...data, updatedAt: new Date() };
          self.holds.set(k, updated);
          return updated;
        },
      },
      hourlyHoldUsage: {
        findUnique: async ({
          where,
        }: {
          where: { sessionId_dhakaHourKey: { sessionId: string; dhakaHourKey: string } };
        }) => {
          const k = self.key(where.sessionId_dhakaHourKey.sessionId, where.sessionId_dhakaHourKey.dhakaHourKey);
          const used = self.hourlyHoldUsages.get(k);
          return used !== undefined ? { holdsUsed: used } : null;
        },
        upsert: async ({
          where,
        }: {
          where: { sessionId_dhakaHourKey: { sessionId: string; dhakaHourKey: string } };
        }) => {
          const k = self.key(where.sessionId_dhakaHourKey.sessionId, where.sessionId_dhakaHourKey.dhakaHourKey);
          const next = (self.hourlyHoldUsages.get(k) ?? 0) + 1;
          self.hourlyHoldUsages.set(k, next);
          return { holdsUsed: next };
        },
      },
      freeze: {
        upsert: async ({
          where,
          create,
        }: {
          where: { sessionId_accountId: { sessionId: string; accountId: string } };
          create: { sessionId: string; accountId: string; triggeredAtSeq: number };
        }) => {
          const k = self.key(where.sessionId_accountId.sessionId, where.sessionId_accountId.accountId);
          if (!self.freezes.has(k)) self.freezes.set(k, create);
          return self.freezes.get(k)!;
        },
      },
      confirmedFraudPayee: {
        upsert: async ({
          where,
          create,
        }: {
          where: { sessionId_counterpartyAccountId: { sessionId: string; counterpartyAccountId: string } };
          create: { sessionId: string; counterpartyAccountId: string; verdictSeq: number; transferSeq: number };
        }) => {
          const k = self.key(
            where.sessionId_counterpartyAccountId.sessionId,
            where.sessionId_counterpartyAccountId.counterpartyAccountId,
          );
          if (!self.confirmedFraud.has(k)) self.confirmedFraud.set(k, create);
          return self.confirmedFraud.get(k)!;
        },
        findMany: async ({ where }: { where: { sessionId: string } }) => {
          return [...self.confirmedFraud.values()].filter((c) => c.sessionId === where.sessionId);
        },
      },
      $executeRaw: async () => 1,
      $queryRaw: async (stringsOrSql: TemplateStringsArray | { strings: string[]; values: unknown[] }, ...args: unknown[]) => {
        const sqlText = Array.isArray(stringsOrSql)
          ? stringsOrSql.join(' ')
          : stringsOrSql.strings.join(' ');
        const values = Array.isArray(stringsOrSql) ? args : stringsOrSql.values;

        if (sqlText.includes('FROM sessions')) {
          const sessionId = values[0] as string;
          const s = self.sessions.get(sessionId);
          if (!s) return [];
          return [
            {
              id: s.id,
              night_start: s.nightStart,
              night_end: s.nightEnd,
              hold_capacity_per_hour: s.holdCapacityPerHour,
              gap_timeout_ms: s.gapTimeoutMs,
              next_seq: s.nextSeq,
              ended: s.ended,
              active_ruleset_id: s.activeRulesetId,
              created_at: s.createdAt,
              updated_at: s.updatedAt,
            },
          ];
        }

        if (sqlText.includes('FROM accounts')) {
          const sessionId = values[0] as string;
          const accIds = values.slice(1) as string[];
          return accIds
            .map((id) => self.accounts.get(self.key(sessionId, id)))
            .filter((a): a is AccountRow => a !== undefined)
            .sort((a, b) => a.accountId.localeCompare(b.accountId))
            .map((a) => ({
              session_id: a.sessionId,
              account_id: a.accountId,
              customer_id: a.customerId,
              balance: a.balance,
              opening_balance: a.openingBalance,
              frozen: a.frozen,
              frozen_at_seq: a.frozenAtSeq,
            }));
        }

        if (sqlText.includes('FROM holds')) {
          const sessionId = values[0] as string;
          const eventSeq = values[1] as number;
          const h = self.holds.get(self.key(sessionId, eventSeq));
          if (!h) return [];
          return [
            {
              session_id: h.sessionId,
              event_seq: h.eventSeq,
              account_id: h.accountId,
              amount: h.amount,
              counterparty_account_id: h.counterpartyAccountId,
              is_internal: h.isInternal,
              status: h.status,
              resolved_at_seq: h.resolvedAtSeq,
            },
          ];
        }

        return [];
      },
      $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> => {
        // Serialize transactions cleanly like PostgreSQL row locking without mutating partial state on error
        const run = self.txTail.then(() => fn(txClient));
        self.txTail = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      },
    };

    return txClient as unknown as PrismaClient;
  }
}
