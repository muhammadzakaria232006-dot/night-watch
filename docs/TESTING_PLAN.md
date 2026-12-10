# Night Watch — Testing & Verification Plan

## 1. Test Stack

- **Test Runner**: Vitest (unit, integration, rules, features, ledger, concurrency)
- **HTTP Integration**: Supertest against Express `app` + real PostgreSQL test database
- **Regression Harness**: `npm run test:night0` (`scripts/compare-night0.ts`)

## 2. Test Suites

### A. Unit & Validation Tests (`src/tests/unit/`)
- Envelope validation (`MALFORMED_JSON`, `MISSING_FIELD`, `INVALID_FIELD`, `UNKNOWN_TYPE`, `UNKNOWN_SESSION`, `UNKNOWN_ACCOUNT`)
- Optional `memo` (`absent`, `null`, `string`, invalid non-string `memo`)
- Required `counterparty.first_seen` key (`null` valid, absent -> `MISSING_FIELD`, bad date -> `INVALID_FIELD`)
- Unknown extra fields ignored without error
- Dhaka timestamp/calendar arithmetic & whole-minute floor rounding
- Large integer (> 32-bit and > 53-bit) parsing and serialization

### B. Rule Language Tests (`src/tests/rules/`)
- Tokenizer & parser across all §1.7 phrasing variations:
  - Outcome-first vs outcome-last, single-sentence vs multi-sentence
  - `all` / `any` / `not` nesting up to 5 levels, spoken lists (`three things: ...`), empty groups
  - All 10 operators (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, `not_in`, `contains_any`, `is_missing`)
  - Missing/null facts (`neq`/`not_in` returning `false`, `not` inverting to `true`)
  - Strict JSON types (`boolean !== number`, typed `in` arrays)
  - Unicode NFC + lowercase `contains_any`, case-sensitive `eq`
  - Priority ascending + Unicode code-point `id` tie-breaking
  - Unknown/unsupported concepts resolving to missing fact without `422`
  - Explicit `422 COMPILATION_FAILED` behavior on `SESSION_START` vs `RULES_UPDATE`

### C. Feature Engine Tests (`src/tests/features/`)
- Dedicated positive, boundary (`t - W`, `t`, `t - W - 1ms`), wrong-event-type, missing-key, and empty-history tests for **all 8 built-in facts** and **all 49 `f.*` features**
- Cross-`RULES_UPDATE` historical visibility
- Response `facts` pruning (no `event.*`, no disabled-rule facts, missing values as `null`)

### D. Ledger & Pipeline Tests (`src/tests/ledger/`)
- 7-step decision pipeline order (`MONEY_IN` -> `FROZEN` -> `INSUFFICIENT_FUNDS` -> `RULES` -> `HOLD_CAPACITY` -> `FREEZE` -> `APPLY`)
- `HOLD` reservation, capacity exhaustion (`HOLD_CAPACITY_EXCEEDED`), non-refund on analyst verdict
- `ANALYST_VERDICT` (`FRAUD` release, `LEGIT` capture, `INTERNAL` receiver credit, `confirmed_fraud` on `TRANSFER` regardless of decision, no-op on already-resolved / future / non-HOLD)
- Account freeze persistence and incoming credits into frozen accounts

### E. Reliability & Concurrency Tests (`src/tests/concurrency/` & `src/tests/integration/`)
- Out-of-order waves (`[4, 3]`, multi-gap drops) within `gap_timeout_ms` (1500 ms) and `< 8 s` request bound
- Stale skipped sequence (`409 STALE_SEQ`)
- Duplicate deliveries before and after `RULES_UPDATE` (exact first response replay)
- Payload mismatch (`409 PAYLOAD_MISMATCH`)
- Parallel burst of 30 concurrent withdrawals on one account (never overdraws)
- Multi-session isolation under concurrent runs
- Persistence across simulated app cache reset / server restart

### F. Night 0 Regression (`npm run test:night0`)
- Replays `Night_Watch_Night_0.json` deliveries (`[4, 3]` out-of-order wave included) against live HTTP server and compares HTTP status, `decision`, `reason_codes`, `matched_rules`, `actions`, `balance_after`, and every key/value in `facts`.
