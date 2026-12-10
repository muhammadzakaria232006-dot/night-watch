# Night Watch — Feature & Fact Registry

Source: `Night_Watch_Rule_Language.pdf` §1.5, §1.6, and §2.

## 1. General Computation Rules (§1.6)

1. **History scope**: Valid, non-duplicate events already processed in this session in `seq` order (`seq < current.seq`), regardless of decision (`APPROVE`, `HOLD`, `DECLINE`, `ACK`). Lost, invalid (`400`), or duplicate requests are NOT in history.
2. **Ruleset continuity**: History persists across `RULES_UPDATE`; a newly introduced rule reads all earlier events of the session.
3. **Shared grouping key**: A past event counts only if it has the same value as the current event at the feature's grouping key. **If the current event lacks that key (absent/`null`), the feature is missing (`null`).** Past events lacking that key never count.
4. **Time window `[t - W, t]`**: Both endpoints are inclusive (`ts_ms >= current_ts_ms - W * 60000 && ts_ms <= current_ts_ms`). Whole minutes "since" are `Math.floor((current_ts_ms - past_ts_ms) / 60000)`.
5. **Only enabled-rule facts emitted**: `facts` on the HTTP response contains every built-in fact and `f.*` feature read by enabled rules in the live ruleset (`null` if missing). Do NOT include `event.*` fields, disabled-rule facts, or non-table concepts.

## 2. Built-In Facts (8 Keywords)

| Keyword | Type | Applicability | Definition |
| :--- | :--- | :--- | :--- |
| `account.balance` | `integer` | Money-out only | Available balance of `account_id` immediately before this event |
| `txn.hour` | `integer` | Money-out only | Dhaka (`UTC+06:00`) hour `0..23` of `event.ts` |
| `txn.geo_is_home` | `boolean` | Money-out with `geo` (`TRANSFER`, `MFS_CASHOUT`) | `event.geo === event.customer.home_geo` (missing on `CARD_TXN`, `BILL_PAY`) |
| `txn.amount_pct_of_monthly_avg` | `integer` | Money-out only | `floor(amount * 100 / max(1, avg_monthly_out))` |
| `counterparty.is_new` | `boolean` | `TRANSFER` only | `counterparty.first_seen === null` |
| `counterparty.first_seen_days` | `integer` | `TRANSFER` with non-null `first_seen` | Calendar days in Dhaka (`UTC+06:00`) between `first_seen` and `event.ts` date |
| `counterparty.confirmed_fraud` | `boolean` | `TRANSFER` only | `true` if an earlier `ANALYST_VERDICT` (`FRAUD`) targeted any earlier `TRANSFER` to same `counterparty.account_id` |
| `counterparty.mins_since_beneficiary_add` | `integer` | `TRANSFER` only | Whole minutes floored since latest earlier `BENEFICIARY_ADD` of same `customer.id` with `beneficiary.account_id === counterparty.account_id`; `null` if never |

## 3. Feature Keywords (`f.*` — All 49 Expanded Features)

| Keyword | Types Included | Filter | Key | Window | Current Counts? | Empty Value | Aggregation |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `f.agents_90m` | `MFS_CASHOUT` | — | `account_id` | 90m | **Yes** | `0` | Distinct `event.agent_id` (typed) |
| `f.bills_20m` | `BILL_PAY` | — | `account_id` | 20m | No | `0` | Count |
| `f.card_30m` | `CARD_TXN` | — | `card_id` | 30m | No | `0` | Count |
| `f.card_cnt_5m` | `CARD_TXN` | — | `card_id` | 5m | No | `0` | Count |
| `f.card_count_10m` | `CARD_TXN` | — | `card_id` | 10m | No | `0` | Count |
| `f.card_max_120m` | `CARD_TXN` | — | `card_id` | 120m | **Yes** | `null` | Max `event.amount` |
| `f.card_max_30m` | `CARD_TXN` | — | `card_id` | 30m | No | `null` | Max `event.amount` |
| `f.card_txn_15m` | `CARD_TXN` | — | `card_id` | 15m | No | `0` | Count |
| `f.cash_count_60m` | `MFS_CASHOUT` | — | `customer.id` | 60m | No | `0` | Count |
| `f.cash_max_45m` | `MFS_CASHOUT` | — | `account_id` | 45m | No | `null` | Max `event.amount` |
| `f.cashouts_10m` | `MFS_CASHOUT` | — | `account_id` | 10m | No | `0` | Count |
| `f.cp_senders_30m` | `TRANSFER` | — | `counterparty.account_id` | 30m | **Yes** | `0` | Distinct `event.account_id` (typed) |
| `f.cust_amt_60m` | `TRANSFER`, `LOGIN` | skip no `amount` | `customer.id` | 60m | No | `0` | Sum `event.amount` |
| `f.dev_big_60m` | `TRANSFER`, `MFS_CASHOUT` | `amount >= 10000` | `device_id` | 60m | No | `0` | Count |
| `f.dev_fail_30m` | `LOGIN` | `success === false` | `device_id` | 30m | No | `0` | Count |
| `f.dev_people_60m` | `LOGIN`, `TRANSFER` | — | `device_id` | 60m | No | `0` | Distinct `event.customer.id` (typed) |
| `f.devices_60m` | `LOGIN` | — | `customer.id` | 60m | No | `0` | Distinct `event.device_id` (typed) |
| `f.failed_25m` | `LOGIN` | `success === false` | `customer.id` | 25m | No | `0` | Count |
| `f.failed_logins_20m` | `LOGIN` | `success === false` | `customer.id` | 20m | No | `0` | Count |
| `f.failed_logins_30m` | `LOGIN` | `success === false` | `customer.id` | 30m | No | `0` | Count |
| `f.failed_logins_45m` | `LOGIN` | `success === false` | `customer.id` | 45m | No | `0` | Count |
| `f.failed_logins_60m` | `LOGIN` | `success === false` | `customer.id` | 60m | No | `0` | Count |
| `f.last_memo` | `TRANSFER` | — | `account_id` | all prior | No | `null` | `event.memo` of latest earlier (`null` if that event lacks memo) |
| `f.last_out_memo` | `TRANSFER`, `MFS_CASHOUT` | — | `account_id` | all prior | No | `null` | `event.memo` of latest earlier (`null` if that event lacks memo) |
| `f.last_reset_method` | `PASSWORD_RESET` | — | `customer.id` | all prior | No | `null` | `event.method` of latest earlier (`null` if missing) |
| `f.mins_since_device_change` | `DEVICE_CHANGE` | — | `customer.id` | all prior | No | `null` | Floored minutes since latest |
| `f.mins_since_fail` | `LOGIN` | `success === false` | `customer.id` | all prior | No | `null` | Floored minutes since latest |
| `f.mins_since_login` | `LOGIN` | `success === true` | `customer.id` | all prior | No | `null` | Floored minutes since latest |
| `f.mins_since_out` | `TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY` | — | `account_id` | all prior | No | `null` | Floored minutes since latest |
| `f.mins_since_reset` | `PASSWORD_RESET` | — | `customer.id` | all prior | No | `null` | Floored minutes since latest |
| `f.mins_since_sim_swap` | `SIM_SWAP` | — | `customer.id` | all prior | No | `null` | Floored minutes since latest |
| `f.new_device` | `DEVICE_CHANGE` | — | `customer.id` | all prior | No | `null` | `event.new_device_id` of latest earlier |
| `f.out_cnt_60m` | 4 out types | — | `account_id` | 60m | No | `0` | Count |
| `f.out_count_10m` | 4 out types | — | `account_id` | 10m | No | `0` | Count |
| `f.out_count_15m` | 4 out types | — | `account_id` | 15m | No | `0` | Count |
| `f.out_count_20m` | 4 out types | — | `account_id` | 20m | No | `0` | Count |
| `f.out_count_25m` | 4 out types | — | `account_id` | 25m | No | `0` | Count |
| `f.out_count_30m` | 4 out types | — | `account_id` | 30m | No | `0` | Count |
| `f.out_new_sum_90m` | `TRANSFER` | `first_seen` missing/null | `account_id` | 90m | No | `0` | Sum `event.amount` |
| `f.out_sum_30m_inc` | 4 out types | — | `account_id` | 30m | **Yes** | `0` | Sum `event.amount` |
| `f.out_sum_15m` | 4 out types | — | `account_id` | 15m | No | `0` | Sum `event.amount` |
| `f.out_sum_30m` | 4 out types | — | `account_id` | 30m | No | `0` | Sum `event.amount` |
| `f.out_sum_60m` | 4 out types | — | `account_id` | 60m | No | `0` | Sum `event.amount` |
| `f.out_sum_90m` | 4 out types | — | `account_id` | 90m | No | `0` | Sum `event.amount` |
| `f.payers_60m` | `TRANSFER` | — | `counterparty.account_id` | 60m | No | `0` | Distinct `event.account_id` (typed) |
| `f.senders_15m` | `TRANSFER` | — | `counterparty.account_id` | 15m | **Yes** | `0` | Distinct `event.account_id` (typed) |
| `f.senders_to_cp_60m` | `TRANSFER` | — | `counterparty.account_id` | 60m | **Yes** | `0` | Distinct `event.account_id` (typed) |
| `f.small_card_10m` | `CARD_TXN` | `amount <= 100` | `card_id` | 10m | No | `0` | Count |
| `f.tr_max_60m` | `TRANSFER` | — | `account_id` | 60m | No | `null` | Max `event.amount` |
