# Night Watch — Rule Language & Compiler Specification

Source: `Night_Watch_Rule_Language.pdf` §1 & §2.

## 1. Input & Compiled AST Structure

### Input Ruleset
```json
{
  "version": "R-1",
  "default": { "decision": "APPROVE", "reason": "NONE" },
  "rules": [
    { "id": "R-ATO-02", "priority": 10, "enabled": true, "text": "..." }
  ]
}
```
Note: Rulesets from the grader are guaranteed well-formed (valid fields, up to 5 levels of nesting, following §1.7 conventions). A rule may intentionally reference a concept not defined in the §2 keyword table.

### Compiled Rule AST
```json
{
  "id": "R-ATO-02",
  "priority": 10,
  "enabled": true,
  "when": { "all": [ ... ] },
  "then": { "decision": "DECLINE", "reason": "ACCOUNT_TAKEOVER", "freeze": true },
  "stop": true
}
```

Condition node forms:
- Leaf: `{ "fact": string, "op": Operator, "value": Value }`
- Conjunction: `{ "all": Condition[] }` (empty `all` = `true`)
- Disjunction: `{ "any": Condition[] }` (empty `any` = `false`)
- Negation: `{ "not": Condition }`

## 2. Evaluation Order & Semantics

1. Filter out rules where `enabled === false`.
2. Sort enabled rules by `priority` ascending; tie-break by `id` in ascending Unicode code-point order.
3. Evaluate each rule's `when` AST to strictly `true` or `false` (no third value, no runtime error).
4. If `when === true`, append `rule.id` to `matched_rules`. If `stop === true`, halt evaluating further rules.
5. If no rule matched, apply `ruleset.default` (`decision`, `reason`).

## 3. Operators & Type Semantics (§1.4)

| Operator | Value Type | Semantics |
| :--- | :--- | :--- |
| `eq` | same JSON type as fact | Exact equality. Strings are case-sensitive with no trimming. |
| `neq` | same JSON type as fact | Inequality. False if missing, `null`, or type mismatch. |
| `gt`, `gte`, `lt`, `lte` | integer | Numeric comparison (`fact` must be integer; booleans are NOT numbers). |
| `in` | array | True if `fact` equals at least one element of matching JSON type. Empty array -> `false`. |
| `not_in` | array | True if `fact` is present (non-null) and equals zero elements. Empty array -> `true` (if fact present). |
| `contains_any` | array of strings | True if `fact` is a string and after Unicode NFC + `.toLowerCase()` on both sides contains at least one element as substring. `""` matches any present string. Empty array -> `false`. |
| `is_missing` | ignored | True iff fact is missing or `null`. `""`, `0`, and `false` are NOT missing. |

**Critical Missing & Type Rules**:
- Every operator except `is_missing` evaluates to **`false`** if the fact is missing, `null`, or of an incompatible JSON type — **including `neq` and `not_in`**.
- An enclosing `not` inverts that `false` to `true`.
- Integers may exceed 32 bits (`bigint` precision required).
- Anything not in the §2 keyword table counts as a **missing fact**.

## 4. Desk English Conventions (§1.7)

The compiler uses a deterministic lexer/tokenizer + grammar-aware recursive-descent parser (never an external LLM API and never fragile single-regex matching):

1. **Sentence & Outcome Separation**:
   - Outcome may appear at the start (`"Decline it as ... when ..."`) or at the end (`"If ..., then decline it as ..."` or two sentences).
   - Decision phrases: `approve it`, `hold it (for the analysts)`, `decline it` (never `stop`, `block`, `reject`, `flag`, `allow`).
   - Reason phrases: `as an account takeover` (`ACCOUNT_TAKEOVER`), `as mule activity` (`MULE_ACTIVITY`), `as a social engineering scam` (`SOCIAL_ENGINEERING_SCAM`), `as card testing` (`CARD_TESTING`), `as a dormant reactivation` (`DORMANT_REACTIVATION`), `with no fraud reason` (`NONE`).
   - Freeze phrase: `and freeze the account` -> `freeze: true` (only on `DECLINE`; otherwise `false`).
   - Stop phrase (always stated): `and don't check any further rules` / `Once that matches, don't check any further rules` -> `stop: true`; `and keep checking the rest` -> `stop: false`.
2. **Logical Grouping**:
   - No ambiguous bare `A and B or C`.
   - `all`: `both ... and ...`, `all of these: ...`, spoken list `two/three/... things: ...`, `and on top of both/all of those ...`, `all of an empty list of conditions are met, which is always true`.
   - `any`: `either ... or ...`, `any one of these: ...`.
   - `not`: `it is not the case that ...` (never `unless`).
3. **Comparison & List Phrasing**:
   - `gte`: `X or more`, `at least X`
   - `lte`: `X or less`, `no more than X`
   - `gt`: `more than X`
   - `lt`: `less than X`
   - `neq`: `is not equal to`, `is something other than`
   - `is_missing`: `is missing or null`
   - `in` / `not_in`: `is one of`, `is none of` (including 1-element lists); `one of an empty list of values, which is never true`
   - `contains_any`: `contains any of these, ignoring case: ...`
   - Open text values appear in `"double quotes"` with exact case, spacing, and Bangla preserved.
   - Typed literals may name types explicitly (`"the number 1"`, `"the string \"7000\""`, `true`, `false`, `null`).
   - Enum values may appear in plain English (`sent by RTGS`, `elderly customers`, `aged 60 or more` -> `"60+"`).
   - Unknown/non-table concepts (e.g., risk score or unsupported window like 5-minute outgoing count) compile to a leaf with a synthetic non-table fact name (resolved as missing at runtime, never emitted in graded `facts`, and never raising `422`).

## 5. Compilation Failure (`422 COMPILATION_FAILED`, §1.8)

- If any enabled rule's text cannot be compiled deterministically (or disabled? Attempt to compile all rules in ruleset or enabled rules — compiling all rules ensures clean failure detection; wait: should a disabled rule with unparseable text fail? §1.8 says *"You could not turn the English of a valid SESSION_START or RULES_UPDATE into rules"* — compiling all rules in `rules` matches that wording): return HTTP `422 {"error":"COMPILATION_FAILED"}`.
- `seq` is STILL consumed (duplicate receives `422`).
- After failed `SESSION_START`: session exists with `config` and `accounts`, and empty rules (`[]`) + `config.rules.default`.
- After failed `RULES_UPDATE`: previous live ruleset remains in force.
