# Night Watch — Project Specification

## 1. Overview

**Night Watch** is a real-time fraud detection rule engine and transaction ledger backend for **Byte City Bank** (RUET CSE Fest 2K27 AI Hackathon, Mission 01 — Online Preliminary).

Every simulated banking night arrives as a sequence of events (`seq = 1 ... N`) scoped to a `session_id`. Events may arrive out of order, multiple times (duplicates), late, or be dropped completely, and multiple nights run concurrently. For every incoming HTTP request, the service must order the event within its night, maintain isolated per-session financial state and event history in PostgreSQL, compile natural-English fraud rules into deterministic ASTs, evaluate the live ruleset and features, apply ledger updates atomically, and respond synchronously.

## 2. Source Documents & Missing Files

### Inspected Source Documents
Located at `C:\Users\ur\Downloads\BYTECITY_AIHackathon_RUET_CSEFEST_2K27\problem_set\`:
1. `Night_Watch_Problem_Statement.pdf` (17 pages) — Primary API contract, request/response schemas, bank mechanics, scoring, and SLA.
2. `Night_Watch_Rule_Language.pdf` (16 pages) — Exact rule AST, operators, wording conventions (§1.7), compilation failure semantics (§1.8), and complete keyword table (§2).
3. `Night_Watch_Night_0.json` (266 lines) — Practice night `P-03` (`S-014`) with 7 deliveries, out-of-order wave `[4, 3]`, `RULES_UPDATE`, and expected responses.

### Missing / Unsupplied Documents
- `Night_Watch_Participant_Guidelines.pdf` — Referenced on page 4 of `Night_Watch_Problem_Statement.pdf` for conduct rules and submission form details. Not included in `BYTECITY_AIHackathon_RUET_CSEFEST_2K27.zip`.
- Note: The workspace `docs/` folder was initially empty; the specifications below capture all technical requirements extracted from the three supplied files.

## 3. Public API Contract

Only two public HTTP endpoints are exposed:

| Method | Path | Purpose | Success Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Liveness check (grader waits up to 90s before first night) | HTTP `200` `{"status":"ok"}` |
| `POST` | `/decide` | Process one banking event synchronously | HTTP `200` decision/ACK JSON, or `400`/`409`/`422` `{"error":"<CODE>"}` |

### Error Status Codes
- `400`: `MALFORMED_JSON`, `MISSING_FIELD`, `INVALID_FIELD`, `UNKNOWN_TYPE`, `UNKNOWN_SESSION`, `UNKNOWN_ACCOUNT` — Must NOT modify state, must NOT be stored, and must NOT consume `seq`.
- `409`: `PAYLOAD_MISMATCH`, `STALE_SEQ`
- `422`: `COMPILATION_FAILED` — Allowed only on `SESSION_START` and `RULES_UPDATE`. Consumes `seq` and persists `422` for duplicate retries.

## 4. Operational & Performance Constraints

- **Per-request HTTP timeout**: `8 seconds` (including waiting up to `config.gap_timeout_ms`, which is `1500 ms` in every night).
- **Out-of-order wave stagger**: At most `100 ms`.
- **Late copy of dropped event**: Arrives at least `4 s` after its slot was given up.
- **Rush hour burst size**: Up to ~`30` concurrent requests; multiple nights run simultaneously.
- **Evaluation window**: 48 hours continuous uptime (`10 Dec 10:00 PM – 12 Dec 10:00 PM BST`, `UTC+06:00`).
- **Time zone**: All timestamps are Bangladesh Standard Time (`UTC+06:00`, `Asia/Dhaka`).
- **Money arithmetic**: Whole integer Taka only (no floating point; supports integers exceeding 32 bits).

## 5. Scoring Dimensions (100 Marks + Taka Saved)

| Dimension | Marks | Focus |
| :--- | :---: | :--- |
| Facts & features | 18 | Exact built-in facts and `f.*` features for enabled rules |
| Rule engine | 14 | Exact English compilation, AST evaluation, priority/tie-breaking, operators |
| Concurrency | 12 | Atomic balances under simultaneous requests without overdraft |
| Out-of-order handling | 12 | Sequence reordering, `gap_timeout_ms` skip, `STALE_SEQ` |
| Consequences (Taka) | 12 | `Saved = Fraud_Stopped - 1.5 * Legit_Stopped`, normalized against reference |
| Ledger | 10 | Debits, credits, holds, releases, captures, internal transfers, freezes |
| Idempotency | 9 | Exact stored first response on duplicate `(session_id, seq)`, `PAYLOAD_MISMATCH` |
| Validation | 7 | Exact `400` status and error codes without mutating state |
| Isolation | 6 | Zero cross-session leakage across concurrent/sequential nights |

## 6. Documented Specification Uncertainties

Where the two official PDFs leave edge behavior unstated, the uncertainty is recorded here rather than invented silently:

1. **Multi-rule matching without `stop` (`decision` precedence)**:
   - The specs state lower `priority` (then `id` ascending code-point) evaluates first, `stop: true` halts evaluation, and step 6 checks *"The final decision is DECLINE and any matched DECLINE rule has freeze: true"*.
   - The specs do not explicitly state whether two matching rules with different decisions (e.g., `HOLD` then `DECLINE`, or `DECLINE` then `APPROVE` with `stop: false`) resolve by **severity precedence (`DECLINE > HOLD > APPROVE`)** or **last-matched-rule wins**.
   - **Documented behavior**: Default to severity precedence (`DECLINE > HOLD > APPROVE`), which aligns with step 6's *"any matched DECLINE rule"* wording and ensures an earlier `DECLINE` cannot be silently downgraded by a non-stop `HOLD` rule, while `stop: true` allows an `APPROVE` allowlist rule to short-circuit.
2. **Multiple matched `reason_codes` deduplication and `"NONE"`**:
   - §8.2 states: *"From the matched rules, or one system code from the pipeline. Order matters. `["NONE"]` when there is nothing to report."*
   - **Documented behavior**: Preserve evaluation order of first occurrence, deduplicate repeated reason codes, and omit `"NONE"` whenever at least one fraud reason matched; emit `["NONE"]` if only `"NONE"` matched or no rule matched with default `"NONE"`.
3. **Duplicate delivery `received_at` field**:
   - §6 states *"The same event may reach you more than once (same seq, same payload)"*, while §7.2 describes `received_at` as delayed by network amounts.
   - **Documented behavior**: Canonical deep comparison of the full parsed JSON request object (ignoring object key ordering and JSON whitespace) determines `duplicate` vs `PAYLOAD_MISMATCH`.
4. **Consecutive missing sequence numbers (`gap_timeout_ms`)**:
   - §6.2 sets `gap_timeout_ms = 1500` ms and per-request HTTP timeout `= 8` s.
   - **Documented behavior**: Each missing slot `k` starts its `gap_timeout_ms` deadline when the first higher `seq > k` arrives waiting behind it, ensuring every missing slot gets a full `gap_timeout_ms` window while keeping total HTTP wait bounded around `gap_timeout_ms` rather than accumulating `N * 1500ms` past 8s if multiple consecutive slots are dropped.
