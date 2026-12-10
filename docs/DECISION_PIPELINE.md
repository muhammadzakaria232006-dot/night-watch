# Night Watch — Bank Decision Pipeline & Ledger Mechanics

Source: `Night_Watch_Problem_Statement.pdf` §10.

## 1. Event Classification

- **Money-in**: `SALARY_CREDIT`, `REMITTANCE_IN`
- **Money-out**: `TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY`
- **Non-money**: All other 9 event types (skip the decision pipeline and respond `ACK`).

## 2. 7-Step Money Decision Pipeline (§10.2)

1. **Step 1 — Money Coming In**:
   - If `SALARY_CREDIT` or `REMITTANCE_IN`: credit `amount` to `account_id` (even if frozen), respond `APPROVE`, `reason_codes: ["NONE"]`, `matched_rules: []`, `actions: []`, `balance_after`, `explanation`. Do not run rule engine.
2. **Step 2 — Frozen Account**:
   - If `account_id` is frozen: respond `DECLINE`, `reason_codes: ["ACCOUNT_FROZEN"]`, `matched_rules: []`, `actions: []`, unchanged `balance_after`, `explanation`.
3. **Step 3 — Insufficient Funds**:
   - If `available_balance < amount`: respond `DECLINE`, `reason_codes: ["INSUFFICIENT_FUNDS"]`, `matched_rules: []`, `actions: []`, unchanged `balance_after`, `explanation`.
4. **Step 4 — Rule Engine**:
   - Compute `facts` (all built-in facts and `f.*` features referenced by enabled rules of the live ruleset).
   - Evaluate enabled rules sorted by `(priority ASC, id code-point ASC)` until end or `stop: true` match.
   - If no rule matches, use `ruleset.default` (`decision`, `reason`).
5. **Step 5 — Hold Capacity**:
   - Let Dhaka hour bucket be `YYYY-MM-DD HH` in `UTC+06:00` of `event.ts`.
   - If Step 4 decision is `HOLD` and `hourly_holds_used >= config.hold_capacity_per_hour`:
     - Change `decision` to `APPROVE`.
     - Set `reason_codes` to `["HOLD_CAPACITY_EXCEEDED"]`.
     - Preserve `matched_rules` unchanged.
     - Do NOT reserve a hold and do NOT increment hold capacity.
6. **Step 6 — Freeze**:
   - If final `decision === "DECLINE"` and at least one matched `DECLINE` rule had `freeze: true`:
     - Freeze `account_id` permanently for the remainder of the session.
     - `actions = [{ "type": "FREEZE", "account_id": account_id }]`.
   - Otherwise `actions = []`.
7. **Step 7 — Apply & Store**:
   - Apply financial effect:
     - `APPROVE` (money-out): subtract `amount` from `available_balance`. If `TRANSFER` with `rail === "INTERNAL"`, immediately add `amount` to `counterparty.account_id`.
     - `HOLD`: subtract `amount` from `available_balance`, increment hourly hold usage (`+1`), create `Hold(OPEN)` record for `(session_id, seq, account_id, amount, counterparty_account_id, is_internal)`. (Do NOT credit `INTERNAL` counterparty yet.)
     - `DECLINE`: no balance change.
   - Set `balance_after` = resulting `available_balance` of `account_id`.
   - Store event + response under `(session_id, seq)`.

## 3. Analyst Verdicts (`ANALYST_VERDICT`)

- References `ref_seq` in the same session and `verdict` (`FRAUD` | `LEGIT`).
- **Hold Resolution**: Only if `ref_seq` was processed as a `HOLD` AND its hold status is still `OPEN`:
  - `FRAUD`: mark hold `RELEASED`; add `amount` back to sender `account_id`'s `available_balance`.
  - `LEGIT`: mark hold `CAPTURED`; if it was an `INTERNAL` transfer, add `amount` to `counterparty.account_id`'s `available_balance`.
  - In all other cases (not `HOLD`, already resolved, skipped, future `ref_seq`, or non-money event): no balance effect.
- **Confirmed Fraud Payee**:
  - If `verdict === "FRAUD"` and the processed `ref_seq` event is a `TRANSFER` (regardless of whether its original decision was `APPROVE`, `HOLD`, or `DECLINE`), record `counterparty.account_id` in `confirmed_fraud_payees` for this session.
  - All subsequent `TRANSFER` events in this session to that `counterparty.account_id` have `counterparty.confirmed_fraud = true`.
- **Capacity invariant**: Resolving a hold never refunds hourly hold capacity.

## 4. Account Freezes

- Permanently marks `account_id` frozen within that `session_id`.
- Blocks all future money-out events at Step 2 (`ACCOUNT_FROZEN`).
- Never blocks `SALARY_CREDIT` or `REMITTANCE_IN` (Step 1 credits normally).

## 5. Documented Ambiguities

- **Multiple matched rules with different decisions**: When a rule with `stop: false` matches and a subsequent rule also matches with a different `decision`, severity precedence (`DECLINE > HOLD > APPROVE`) is used, preserving all matched rule IDs in evaluation order and deduplicating non-`NONE` `reason_codes` in first-seen order (falling back to `["NONE"]` if empty).
