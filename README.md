# Night Watch — Real-Time Fraud Detection Engine

Real-time fraud rule compilation, event ordering, and transactional banking ledger backend built for the **RUET CSE Fest 2K27 AI Hackathon (Byte City — Mission 01)**.

## 1. Project Overview

Night Watch receives streaming banking events for isolated simulated nights (`session_id`), restores out-of-order deliveries within `gap_timeout_ms`, enforces `(session_id, seq)` idempotency, compiles natural-English fraud rules into deterministic ASTs without external LLMs, evaluates built-in facts and historical features, applies the 7-step bank decision pipeline atomically in PostgreSQL, and returns synchronous HTTP JSON responses within 8 seconds.

## 2. Architecture

```text
HTTP Request (GET /health | POST /decide)
  └─ Express Middleware (request ID, BigInt-safe JSON parser, sanitized error handling)
       └─ Strict Validator (envelope, all 15 event types, 400 error mapping)
            └─ Event Processor & Orderer (UNKNOWN_SESSION/ACCOUNT, gap_timeout_ms barrier, STALE_SEQ)
                 └─ Idempotency Manager (canonical payload hash, replay, PAYLOAD_MISMATCH)
                      └─ PostgreSQL Transaction (SELECT ... FOR UPDATE on Session & Accounts)
                           ├─ English Rule Compiler & Evaluator (AST, 10 operators, priority/id sort)
                           ├─ Feature Engine (8 built-in facts, 49 f.* features, enabled-rule pruning)
                           └─ 7-Step Decision Pipeline & Ledger (holds, freezes, internal transfers, verdicts)
```

Detailed design specs live in [docs/](file:///c:/Users/ur/Desktop/night-watch/docs/PROJECT_SPEC.md).

## 3. Technology Stack

- **Runtime**: Node.js (`>=20`) + TypeScript (`strict: true`)
- **HTTP Framework**: Express.js
- **Database & ORM**: PostgreSQL + Prisma ORM (`BIGINT` whole-integer Taka precision)
- **Validation**: Zod + custom strict payload validator
- **Testing**: Vitest + Supertest

## 4. Installation

```bash
npm install
npx prisma generate
```

## 5. Environment Configuration

Copy `.env.example` to `.env` (or `.env.local` for local overrides, ignored by Git):

```env
PORT=3000
NODE_ENV=development
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/night_watch?schema=public&connection_limit=20&pool_timeout=10"
```

## 6. Database Setup

Ensure PostgreSQL is running and create the target database (for example, `night_watch`).

## 7. Prisma Migration

Apply the included initial migration:

```bash
npx prisma migrate deploy
```

For local schema development:

```bash
npx prisma migrate dev
```

## 8. Local Development

```bash
npm run dev
```

Production build & run:

```bash
npm run build
npm start
```

## 9. Testing

Run the unit, rule-language, feature-registry, ledger, and in-memory end-to-end suites:

```bash
npm test
```

Run the live PostgreSQL concurrency & integration suite (requires `DATABASE_URL` and applied migrations):

```bash
npm run test:db
```

## 10. Night 0 Regression Testing

Replay `src/tests/fixtures/Night_Watch_Night_0.json` (including the concurrent `[4, 3]` out-of-order wave) against a local PostgreSQL-backed instance or a live deployed URL:

```bash
# Against local DATABASE_URL
npm run test:night0

# Against deployed HTTPS service
NIGHT_WATCH_URL=https://your-service.onrender.com npm run test:night0
```

## 11. Docker Deployment

```bash
docker compose up --build -d
```

The container automatically runs `npx prisma migrate deploy` before starting `node dist/server.js` on `0.0.0.0:3000`.

## 12. API Endpoints

- `GET /health` → HTTP `200` `{"status":"ok"}`
- `POST /decide` → Accepts a single JSON event and synchronously returns:
  - HTTP `200` money decision (`decision`, `reason_codes`, `matched_rules`, `actions`, `balance_after`, `facts` when rule engine ran, `explanation`) or non-money `ACK`
  - HTTP `400` (`MALFORMED_JSON`, `MISSING_FIELD`, `INVALID_FIELD`, `UNKNOWN_TYPE`, `UNKNOWN_SESSION`, `UNKNOWN_ACCOUNT`)
  - HTTP `409` (`PAYLOAD_MISMATCH`, `STALE_SEQ`)
  - HTTP `422` (`COMPILATION_FAILED` on `SESSION_START` or `RULES_UPDATE`)

## 13. GitHub Setup

```bash
git add .
git commit -m "chore: prepare production build, migrations, Docker, and README"
git push origin main
```

## 14. Production Deployment (Render + PostgreSQL HTTPS)

1. Provision a **PostgreSQL** instance on Render.
2. Create a **Web Service** on Render connected to your GitHub repository:
   - **Build Command**: `npm ci && npx prisma generate && npm run build`
   - **Start Command**: `npm start` (runs `prisma migrate deploy && node dist/server.js`)
   - **Health Check Path**: `/health`
3. Set Environment Variables on the Render Web Service:
   - `NODE_ENV=production`
   - `DATABASE_URL` = your Render PostgreSQL **Internal Database URL** (with `?connection_limit=20&pool_timeout=10` appended if desired)
4. Verify your public HTTPS endpoint:
   - `GET https://<your-service>.onrender.com/health` → `{"status":"ok"}`
   - `NIGHT_WATCH_URL=https://<your-service>.onrender.com npm run test:night0`
