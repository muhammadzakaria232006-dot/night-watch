# Night Watch — System Architecture

## 1. Architectural Overview

Night Watch is a stateless HTTP API backed by PostgreSQL (via Prisma ORM) designed for multi-process horizontal safety, deterministic rule compilation, and strict per-session isolation.

```text
HTTP Request (GET /health | POST /decide)
    │
    ▼
Express Middleware (request ID, JSON syntax guard, logging)
    │
    ▼
Request Validation (Zod + custom envelope/type/value validator)
    │  └─ Invalid payload -> 400 (stateless, no seq consumed)
    ▼
Session Existence & Account Check
    │  ├─ Unknown session (non-SESSION_START) -> 400 UNKNOWN_SESSION
    │  └─ Unknown account (money event)      -> 400 UNKNOWN_ACCOUNT
    ▼
Event Ordering & Idempotency Barrier
    │  ├─ Stored (session_id, seq) + same canonical payload -> return stored status & body
    │  ├─ Stored (session_id, seq) + diff canonical payload -> 409 PAYLOAD_MISMATCH
    │  ├─ seq < next_seq (skipped)                          -> 409 STALE_SEQ
    │  └─ seq > next_seq -> wait up to gap_timeout_ms for missing slots (PG NOTIFY / polling fallback)
    ▼
PostgreSQL Transaction (Row-Locked Session + Accounts)
    │
    ├─ SESSION_START / RULES_UPDATE ─► English Rule Compiler ─► AST + Cache (or 422)
    ├─ Non-Money Events             ─► History / Verdict / Session End ─► ACK
    └─ Money Events                 ─► 7-Step Bank Decision Pipeline:
                                         1. Money In (credit)
                                         2. Frozen Check
                                         3. Funds Check
                                         4. Feature Engine + Rule Evaluator
                                         5. Hold Capacity (Dhaka Hour)
                                         6. Freeze Application
                                         7. Ledger Update & Persist
    │
    ▼
Persist Event + Canonical Payload + Exact Response + Advance next_seq
    │
    ▼
HTTP JSON Response
```

## 2. Module Responsibilities

- `src/config/`: Environment variable parsing (`PORT`, `DATABASE_URL`, `NODE_ENV`), Prisma client lifecycle, and PostgreSQL connection pooling.
- `src/routes/` & `src/controllers/`: Minimal HTTP adapters for `/health` and `/decide` without business logic.
- `src/middleware/`: Malformed JSON catcher (`400 MALFORMED_JSON`), correlation request ID injection, structured JSON logging, centralized error mapping (never leaks stack traces).
- `src/validators/`: Strict validation of envelope, event types, nested blocks, whole-integer Taka amounts, and `YYYY-MM-DDTHH:MM:SS+06:00` timestamps while ignoring unknown fields.
- `src/engine/`:
  - `session-manager.ts`: `SESSION_START` initialization and `SESSION_END` handling.
  - `idempotency-manager.ts`: Canonical JSON hashing/comparison and replay of stored responses.
  - `event-orderer.ts`: Distributed-safe sequence gate using PostgreSQL state (`next_seq`, `skipped_seqs`, `gap_deadlines`) plus in-process wakeup notifications and short backoff polling for multi-process coordination.
  - `event-processor.ts`: Transactional orchestration inside `SELECT ... FOR UPDATE` on the session row.
  - `decision-engine.ts`: Executes the 7-step Bank Decision Pipeline.
- `src/rules/`:
  - `keyword-registry.ts`: Authoritative mapping of English phrases, enums, event types, built-in facts, and `f.*` features.
  - `rule-parser.ts`: Grammar-aware tokenizer and recursive-descent AST parser for Section 1.7 English rule syntax.
  - `rule-compiler.ts`: Compiles rulesets on `SESSION_START` / `RULES_UPDATE` into validated rule ASTs and extracts referenced keywords; caches compiled rulesets in memory keyed by `(session_id, ruleset_version, rules_hash)` with DB persistence as source of truth.
  - `rule-evaluator.ts` & `condition-evaluator.ts`: Evaluates compiled rules in `(priority, id code-point)` order with strict type semantics.
- `src/features/`:
  - `feature-registry.ts`: Metadata registry of all 8 built-in facts and 49 `f.*` features.
  - `feature-calculator.ts` & `fact-resolver.ts`: Computes facts from persisted session event history (`seq < current.seq`, ordered by `seq` / `ts`) and filters `facts` output to enabled-rule built-in facts and features.
- `src/ledger/`:
  - `account-manager.ts`, `balance-manager.ts`, `hold-manager.ts`, `freeze-manager.ts`, `verdict-manager.ts`, `transfer-manager.ts`: Atomic integer-Taka balance updates, holds, captures/releases, freezes, internal transfer credits, and confirmed-fraud payee tracking.
- `src/repositories/`: Typed Prisma data access layer.
- `src/utils/`: Dhaka timezone/calendar utilities, canonical JSON and big-integer serialization, domain error types, and structured logger.

## 3. Concurrency, Multi-Process Safety & Locking

1. **Database-First Synchronization**:
   - Every session has a row in `sessions` storing `next_seq` (initially `1`, advancing to `2` after `SESSION_START`).
   - Financial and sequence transitions execute inside a PostgreSQL `READ COMMITTED` transaction acquiring a row lock `SELECT ... FROM sessions WHERE id = $1 FOR UPDATE` first, followed by `accounts` ordered by `account_id ASC` to guarantee deadlock freedom.
2. **Sequence Ordering & Bounded Gap Wait**:
   - When `seq > next_seq`, the request records missing slot gap deadlines (`first_observed_at + gap_timeout_ms`) in PostgreSQL (and wakes listeners via PostgreSQL `LISTEN/NOTIFY` or short local condition variable / bounded DB poll so multiple Node processes coordinate seamlessly).
   - Once `seq === next_seq` or all missing slots `< seq` pass their `gap_timeout_ms` deadline, the transaction locks the session row, marks expired missing slots as `SKIPPED` (`SkippedSeq` table), processes `seq`, advances `next_seq = seq + 1`, and commits atomically.
   - Total wait per request is bounded around `gap_timeout_ms` (1500 ms), safely inside the 8-second HTTP timeout.
3. **Whole-Integer Money Safety (`> 32-bit`)**:
   - PostgreSQL uses `BIGINT` (signed 64-bit integer) for `balance`, `amount`, and numeric rule values.
   - TypeScript uses `bigint` for monetary calculations and numeric rule comparisons, with a safe JSON serializer/parser that preserves arbitrary-precision integers.
