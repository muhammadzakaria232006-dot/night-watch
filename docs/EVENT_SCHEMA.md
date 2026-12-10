# Night Watch — Event Schema & Validation Specification

Source: `Night_Watch_Problem_Statement.pdf` §7 & §8.

## 1. General Envelope (All 15 Event Types)

Every `POST /decide` body must be a JSON object containing:

| Field | Type | Constraints |
| :--- | :--- | :--- |
| `session_id` | `string` | Required, non-null, non-empty string |
| `seq` | `integer` | Required, non-null whole integer `>= 1` (`1 ... N`) |
| `type` | `string` | Required, non-null, one of the 15 known event types |
| `ts` | `timestamp` | Required, non-null `YYYY-MM-DDTHH:MM:SS+06:00` (valid calendar date & time; strictly increasing with `seq`) |
| `received_at` | `timestamp` | Required, non-null `YYYY-MM-DDTHH:MM:SS+06:00` (delivery metadata; ignored in chronology & rules) |

Unknown fields may appear on any event or nested block and MUST be ignored (preserved only if part of raw payload comparison? Wait: canonical comparison compares the full received JSON object for exact duplicate vs mismatch detection, while unknown fields are ignored during validation and rule evaluation).

## 2. Shared Nested Blocks

### `customer` Block
| Field | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `string` | Required, non-null (`C-...`) |
| `segment` | `enum` | `STUDENT`, `SALARIED`, `BUSINESS`, `ELDERLY`, `EXPAT_FAMILY`, `GENERAL` |
| `age_band` | `enum` | `18-25`, `26-35`, `36-45`, `46-59`, `60+` |
| `account_age_days` | `integer` | Required, non-null integer `>= 0` |
| `last_active_days` | `integer` | Required, non-null integer `>= 0` |
| `avg_monthly_out` | `integer` | Required, non-null integer `>= 0` |
| `home_geo` | `string` | Required, non-null |

### `counterparty` Block (`TRANSFER`)
| Field | Type | Constraints |
| :--- | :--- | :--- |
| `account_id` | `string` | Required, non-null (`A-...` or `X-...`) |
| `bank` | `string` | Required, non-null |
| `name` | `string` | Required, non-null |
| `first_seen` | `date \| null` | **Key is required**; value is `YYYY-MM-DD` valid calendar date or `null` |

### `beneficiary` Block (`BENEFICIARY_ADD`)
| Field | Type | Constraints |
| :--- | :--- | :--- |
| `account_id` | `string` | Required, non-null |
| `bank` | `string` | Required, non-null |
| `name` | `string` | Required, non-null |

### `merchant` Block (`CARD_TXN`)
| Field | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `string` | Required, non-null |
| `category` | `string` | Required, non-null (e.g. `GROCERY`) |
| `country` | `string` | Required, non-null (e.g. `BD`) |

### `config` Block (`SESSION_START`)
| Field | Type | Constraints |
| :--- | :--- | :--- |
| `night_start` | `timestamp` | Required, valid timestamp |
| `night_end` | `timestamp` | Required, valid timestamp |
| `hold_capacity_per_hour` | `integer` | Required, integer `>= 0` |
| `gap_timeout_ms` | `integer` | Required, integer `>= 0` (1500 in every night) |
| `accounts` | `array` | Required, array of `{ account_id: string, customer_id: string, balance: integer >= 0 }` |
| `rules` | `ruleset` | Required `{ version: string, default: { decision, reason }, rules: [...] }` |

## 3. Event Types & Required Type-Specific Fields

| Event Type | Category | Additional Required Fields (beyond envelope) |
| :--- | :--- | :--- |
| `SESSION_START` | Non-money | `config` (`seq` must be `1`) |
| `SESSION_END` | Non-money | *(none)* |
| `RULES_UPDATE` | Non-money | `rules` |
| `ANALYST_VERDICT` | Non-money | `ref_seq` (integer), `verdict` (`FRAUD` \| `LEGIT`) |
| `BENEFICIARY_ADD` | Non-money | `customer`, `beneficiary` |
| `DEVICE_CHANGE` | Non-money | `customer`, `old_device_id`, `new_device_id` |
| `LOGIN` | Non-money | `customer`, `device_id`, `geo`, `success` (boolean) |
| `PASSWORD_RESET` | Non-money | `customer`, `device_id`, `method` |
| `SIM_SWAP` | Non-money | `customer` |
| `TRANSFER` | Money-out | `customer`, `account_id`, `amount` (>0 int), `rail` (`NPSB`\|`BEFTN`\|`RTGS`\|`INTERNAL`), `device_id`, `geo`, `counterparty`, `memo` (**optional**, `string \| null \| absent`) |
| `MFS_CASHOUT` | Money-out | `customer`, `account_id`, `amount` (>0 int), `agent_id`, `geo`, `memo` (**optional**, `string \| null \| absent`) |
| `CARD_TXN` | Money-out | `customer`, `account_id`, `amount` (>0 int), `card_id`, `merchant`, `entry_mode` (`ONLINE` \| `POS`) |
| `BILL_PAY` | Money-out | `customer`, `account_id`, `amount` (>0 int), `biller_category` |
| `SALARY_CREDIT` | Money-in | `customer`, `account_id`, `amount` (>0 int), `source` |
| `REMITTANCE_IN` | Money-in | `customer`, `account_id`, `amount` (>0 int), `source_country` |

## 4. Validation Precedence & Error Responses (§8.4)

Each invalid test event has **exactly one** problem. Invalid `400` requests modify no state, are not stored, and do not consume `seq`.

1. `400 MALFORMED_JSON` — Body is invalid JSON or not a JSON object.
2. `400 MISSING_FIELD` — Any required field (top-level or nested) is absent or `null` (except `memo`, which may be absent/null, and `counterparty.first_seen`, whose key is required but whose value may be `null`).
3. `400 UNKNOWN_TYPE` — `type` is a string not in the 15 known event types (if `type` is non-string, `400 INVALID_FIELD`).
4. `400 INVALID_FIELD` — Wrong type or impossible value (non-integer or `<= 0` `amount`, non-integer `seq` or `seq < 1`, invalid enum, malformed/impossible timestamp or `first_seen` date, non-string `memo` when present and non-null, negative counts/balances).
5. `400 UNKNOWN_SESSION` — For any event other than `SESSION_START`, `session_id` has not had a `SESSION_START` yet.
6. `400 UNKNOWN_ACCOUNT` — For any money event, `account_id` is not in `config.accounts`, OR for `TRANSFER` with `rail === "INTERNAL"`, `counterparty.account_id` is not in `config.accounts`.
7. `409 PAYLOAD_MISMATCH` — `(session_id, seq)` was already processed (with 200 or 422), and the canonical payload differs from the stored payload.
8. `409 STALE_SEQ` — `seq < next_seq` and no stored event exists for `(session_id, seq)` (the slot was permanently skipped).
9. `422 COMPILATION_FAILED` — Only on `SESSION_START` or `RULES_UPDATE` when English ruleset compilation fails. Consumes `seq`.

## 5. Success Response Schemas (§8.1–8.3)

### Non-Money Events (`200 OK`)
```json
{
  "decision": "ACK",
  "reason_codes": ["NONE"],
  "matched_rules": [],
  "actions": []
}
```

### Money Events (`200 OK`)
```json
{
  "decision": "APPROVE" | "HOLD" | "DECLINE",
  "reason_codes": ["ACCOUNT_TAKEOVER"],
  "matched_rules": ["R-ATO-03"],
  "actions": [],
  "balance_after": 65000,
  "facts": {
    "f.mins_since_sim_swap": 15
  },
  "explanation": "..."
}
```
- `facts`: Present whenever the event reached Step 4 (Rule Engine); contains every built-in fact and `f.*` feature read by **enabled** rules in the live ruleset (`null` if missing). Never includes `event.*` fields or disabled-rule facts. Omitted (or `{}`) if the event ended at Step 1, 2, or 3.
- `actions`: `[]`, or `[{"type":"FREEZE","account_id":"<account_id>"}]` when Step 6 triggers a freeze.
- `reason_codes`: Fraud families (`ACCOUNT_TAKEOVER`, `MULE_ACTIVITY`, `SOCIAL_ENGINEERING_SCAM`, `CARD_TESTING`, `DORMANT_REACTIVATION`, `NONE`) or pipeline system codes (`ACCOUNT_FROZEN`, `INSUFFICIENT_FUNDS`, `HOLD_CAPACITY_EXCEEDED`).
