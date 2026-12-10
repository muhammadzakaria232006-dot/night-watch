import type { EventType } from '../types/events.js';
import type { Token } from './rule-types.js';

interface FeatureSpecEntry {
  keyword: string;
  metric: 'count' | 'sum' | 'max' | 'distinct' | 'latest' | 'mins_since';
  eventTypes: EventType[];
  groupingKey: 'account_id' | 'customer.id' | 'card_id' | 'device_id' | 'counterparty.account_id';
  windowMinutes: number | null;
  includeCurrent: boolean;
  filter?: string;
  distinctTarget?: string;
  latestTarget?: string;
}

const OUTGOING_TYPES: EventType[] = ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'];

export const FEATURE_SPEC_ENTRIES: FeatureSpecEntry[] = [
  { keyword: 'f.agents_90m', metric: 'distinct', distinctTarget: 'agent_id', eventTypes: ['MFS_CASHOUT'], groupingKey: 'account_id', windowMinutes: 90, includeCurrent: true },
  { keyword: 'f.bills_20m', metric: 'count', eventTypes: ['BILL_PAY'], groupingKey: 'account_id', windowMinutes: 20, includeCurrent: false },
  { keyword: 'f.card_30m', metric: 'count', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 30, includeCurrent: false },
  { keyword: 'f.card_cnt_5m', metric: 'count', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 5, includeCurrent: false },
  { keyword: 'f.card_count_10m', metric: 'count', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 10, includeCurrent: false },
  { keyword: 'f.card_max_120m', metric: 'max', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 120, includeCurrent: true },
  { keyword: 'f.card_max_30m', metric: 'max', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 30, includeCurrent: false },
  { keyword: 'f.card_txn_15m', metric: 'count', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 15, includeCurrent: false },
  { keyword: 'f.cash_count_60m', metric: 'count', eventTypes: ['MFS_CASHOUT'], groupingKey: 'customer.id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.cash_max_45m', metric: 'max', eventTypes: ['MFS_CASHOUT'], groupingKey: 'account_id', windowMinutes: 45, includeCurrent: false },
  { keyword: 'f.cashouts_10m', metric: 'count', eventTypes: ['MFS_CASHOUT'], groupingKey: 'account_id', windowMinutes: 10, includeCurrent: false },
  { keyword: 'f.cp_senders_30m', metric: 'distinct', distinctTarget: 'account_id', eventTypes: ['TRANSFER'], groupingKey: 'counterparty.account_id', windowMinutes: 30, includeCurrent: true },
  { keyword: 'f.cust_amt_60m', metric: 'sum', eventTypes: ['TRANSFER', 'LOGIN'], groupingKey: 'customer.id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.dev_big_60m', metric: 'count', eventTypes: ['TRANSFER', 'MFS_CASHOUT'], groupingKey: 'device_id', windowMinutes: 60, includeCurrent: false, filter: 'amount_gte_10000' },
  { keyword: 'f.dev_fail_30m', metric: 'count', eventTypes: ['LOGIN'], groupingKey: 'device_id', windowMinutes: 30, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.dev_people_60m', metric: 'distinct', distinctTarget: 'customer.id', eventTypes: ['LOGIN', 'TRANSFER'], groupingKey: 'device_id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.devices_60m', metric: 'distinct', distinctTarget: 'device_id', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.failed_25m', metric: 'count', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: 25, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.failed_logins_20m', metric: 'count', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: 20, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.failed_logins_30m', metric: 'count', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: 30, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.failed_logins_45m', metric: 'count', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: 45, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.failed_logins_60m', metric: 'count', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: 60, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.last_memo', metric: 'latest', latestTarget: 'memo', eventTypes: ['TRANSFER'], groupingKey: 'account_id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.last_out_memo', metric: 'latest', latestTarget: 'memo', eventTypes: ['TRANSFER', 'MFS_CASHOUT'], groupingKey: 'account_id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.last_reset_method', metric: 'latest', latestTarget: 'method', eventTypes: ['PASSWORD_RESET'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.mins_since_device_change', metric: 'mins_since', eventTypes: ['DEVICE_CHANGE'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.mins_since_fail', metric: 'mins_since', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false, filter: 'success_false' },
  { keyword: 'f.mins_since_login', metric: 'mins_since', eventTypes: ['LOGIN'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false, filter: 'success_true' },
  { keyword: 'f.mins_since_out', metric: 'mins_since', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.mins_since_reset', metric: 'mins_since', eventTypes: ['PASSWORD_RESET'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.mins_since_sim_swap', metric: 'mins_since', eventTypes: ['SIM_SWAP'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.new_device', metric: 'latest', latestTarget: 'new_device_id', eventTypes: ['DEVICE_CHANGE'], groupingKey: 'customer.id', windowMinutes: null, includeCurrent: false },
  { keyword: 'f.out_cnt_60m', metric: 'count', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.out_count_10m', metric: 'count', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 10, includeCurrent: false },
  { keyword: 'f.out_count_15m', metric: 'count', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 15, includeCurrent: false },
  { keyword: 'f.out_count_20m', metric: 'count', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 20, includeCurrent: false },
  { keyword: 'f.out_count_25m', metric: 'count', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 25, includeCurrent: false },
  { keyword: 'f.out_count_30m', metric: 'count', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 30, includeCurrent: false },
  { keyword: 'f.out_new_sum_90m', metric: 'sum', eventTypes: ['TRANSFER'], groupingKey: 'account_id', windowMinutes: 90, includeCurrent: false, filter: 'first_seen_missing' },
  { keyword: 'f.out_sum_30m_inc', metric: 'sum', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 30, includeCurrent: true },
  { keyword: 'f.out_sum_15m', metric: 'sum', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 15, includeCurrent: false },
  { keyword: 'f.out_sum_30m', metric: 'sum', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 30, includeCurrent: false },
  { keyword: 'f.out_sum_60m', metric: 'sum', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.out_sum_90m', metric: 'sum', eventTypes: OUTGOING_TYPES, groupingKey: 'account_id', windowMinutes: 90, includeCurrent: false },
  { keyword: 'f.payers_60m', metric: 'distinct', distinctTarget: 'account_id', eventTypes: ['TRANSFER'], groupingKey: 'counterparty.account_id', windowMinutes: 60, includeCurrent: false },
  { keyword: 'f.senders_15m', metric: 'distinct', distinctTarget: 'account_id', eventTypes: ['TRANSFER'], groupingKey: 'counterparty.account_id', windowMinutes: 15, includeCurrent: true },
  { keyword: 'f.senders_to_cp_60m', metric: 'distinct', distinctTarget: 'account_id', eventTypes: ['TRANSFER'], groupingKey: 'counterparty.account_id', windowMinutes: 60, includeCurrent: true },
  { keyword: 'f.small_card_10m', metric: 'count', eventTypes: ['CARD_TXN'], groupingKey: 'card_id', windowMinutes: 10, includeCurrent: false, filter: 'amount_lte_100' },
  { keyword: 'f.tr_max_60m', metric: 'max', eventTypes: ['TRANSFER'], groupingKey: 'account_id', windowMinutes: 60, includeCurrent: false },
];

function tokensToPhrase(tokens: Token[]): string {
  return tokens
    .filter((t) => t.kind !== 'COMMA' && t.kind !== 'SEMICOLON' && t.kind !== 'COLON' && t.kind !== 'PERIOD')
    .map((t) => (t.kind === 'STRING' ? `"${t.raw}"` : t.lower))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sameEventSet(a: EventType[], b: EventType[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((x) => setA.has(x));
}

function detectWindowMinutes(text: string): number | null {
  const patterns = [
    /\bin the (\d+) minutes? before\b/,
    /\bin the last (\d+) minutes?\b/,
    /\bin the past (\d+) minutes?\b/,
    /\bduring the last (\d+) minutes?\b/,
    /\bwithin the last (\d+) minutes?\b/,
    /\bover the last (\d+) minutes?\b/,
    /\bover the past (\d+) minutes?\b/,
    /\bwhose time is in the (\d+) minutes? before\b/,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      return Number(m[1]);
    }
  }
  return null;
}

function detectEventTypes(text: string): EventType[] {
  // Remove parenthetical list inside "outgoing payments (...)" so individual types aren't double-detected
  if (/\boutgoing payments?\b/.test(text)) {
    return OUTGOING_TYPES;
  }

  const found = new Set<EventType>();
  if (/\btransfers?\b/.test(text)) found.add('TRANSFER');
  if (/\bmfs cash-?outs?\b|\bmfs cash outs?\b/.test(text)) found.add('MFS_CASHOUT');
  if (/\bcard payments?\b|\bcard transactions?\b/.test(text)) found.add('CARD_TXN');
  if (/\bbill payments?\b/.test(text)) found.add('BILL_PAY');
  if (/\blogins?\b|\blog in\b|\blogged in\b/.test(text)) found.add('LOGIN');
  if (/\bdevice changes?\b|\bchanged (?:their |his |her |the )?device\b/.test(text)) found.add('DEVICE_CHANGE');
  if (/\bsim swaps?\b|\bsim (?:card )?(?:was |is )?(?:swapped|replaced)\b/.test(text)) found.add('SIM_SWAP');
  if (/\bpassword resets?\b|\bpassword (?:was |is )?reset\b/.test(text)) found.add('PASSWORD_RESET');
  if (/\bbeneficiar(?:y|ies)\b/.test(text)) found.add('BENEFICIARY_ADD');

  return [...found];
}

function detectGroupingKey(
  text: string,
  eventTypes: EventType[],
): FeatureSpecEntry['groupingKey'] | null {
  if (/\b(?:same|this|the) (?:payee|counterparty)\b|\bto (?:the )?same payee\b/.test(text)) {
    return 'counterparty.account_id';
  }
  if (/\b(?:same|this|the) card\b/.test(text)) {
    return 'card_id';
  }
  if (/\b(?:same|this|the) device\b|\bfrom (?:this|the same) device\b|\bon (?:this|the same) device\b/.test(text)) {
    return 'device_id';
  }
  if (/\b(?:same|this|the) account\b|\bfrom (?:this|the) account\b/.test(text)) {
    return 'account_id';
  }
  if (/\b(?:same|this|the|their) customer\b|\bcustomer'?s\b|\bthey\b/.test(text)) {
    return 'customer.id';
  }
  if (sameEventSet(eventTypes, ['CARD_TXN'])) return 'card_id';
  if (sameEventSet(eventTypes, ['BILL_PAY']) || sameEventSet(eventTypes, OUTGOING_TYPES)) return 'account_id';
  if (sameEventSet(eventTypes, ['SIM_SWAP']) || sameEventSet(eventTypes, ['DEVICE_CHANGE']) || sameEventSet(eventTypes, ['PASSWORD_RESET']) || sameEventSet(eventTypes, ['LOGIN'])) {
    return 'customer.id';
  }
  return null;
}

export function resolveFactPhrase(tokens: Token[]): string | null {
  const text = tokensToPhrase(tokens);
  if (!text) return null;

  // 1. Specific Built-in facts first (before feature window heuristics)
  if (
    /\b(?:minutes|mins) since .*?\badded\b.*?\bbeneficiary\b/.test(text) ||
    /\bminutes .*?\badded\b.*?\bpayee as a beneficiary\b/.test(text) ||
    /\badded\b.*?\bbeneficiary\b/.test(text)
  ) {
    if (!/\bsaved as a payee\b/.test(text)) {
      return 'counterparty.mins_since_beneficiary_add';
    }
  }
  if (
    /\bnever paid before\b/.test(text) ||
    /\bpayee is new\b/.test(text) ||
    /\bwhether the payee is new\b/.test(text) ||
    /\btransfer to a new payee\b/.test(text)
  ) {
    // Watch out for f.out_new_sum_90m ("sum ... to a payee they have never paid before in the 90 minutes...")
    if (!/\b(?:sum|total)\b/.test(text) && detectWindowMinutes(text) === null) {
      return 'counterparty.is_new';
    }
  }
  if (/\bconfirmed as a fraudster\b|\bconfirmed fraudster\b|\bconfirmed fraud\b/.test(text)) {
    return 'counterparty.confirmed_fraud';
  }
  if (
    (/\bdays ago\b.*?\bfirst paid\b|\bdays since\b.*?\bfirst paid\b|\bfirst paid this payee\b.*?\bdays\b|\bfirst paid this payee\b/.test(
      text,
    )) &&
    !/\bdate\b|\bwhen\b/.test(text)
  ) {
    return 'counterparty.first_seen_days';
  }
  if (
    /\bavailable balance\b/.test(text) ||
    /\bcould still spend\b/.test(text) ||
    /\baccount(?:'s)? balance\b/.test(text)
  ) {
    return 'account.balance';
  }
  if (/\bpercentage of .*?average monthly\b|\bpercent of .*?monthly\b|\btxn\.amount_pct_of_monthly_avg\b/.test(text)) {
    return 'txn.amount_pct_of_monthly_avg';
  }
  if (/\bhour\b.*\bdhaka\b|\bdhaka hour\b|\bhour when the event happened\b/.test(text)) {
    return 'txn.hour';
  }
  if (
    /\b(?:made |sent |logged in |event )?from (?:the )?(?:customer'?s|their) (?:usual city|home geo|home city|home location)\b/.test(
      text,
    ) ||
    /\b(?:whether )?(?:the )?(?:geo|location) is (?:the )?(?:customer'?s|their) (?:usual city|home(?: geo| city| location)?)\b/.test(
      text,
    )
  ) {
    return 'txn.geo_is_home';
  }

  // 2. Time-since features ("was swapped", "minutes ago", "minutes since", "latest earlier")
  const windowMinutes = detectWindowMinutes(text);
  const eventTypes = detectEventTypes(text);

  if (windowMinutes === null) {
    if (sameEventSet(eventTypes, ['SIM_SWAP'])) return 'f.mins_since_sim_swap';
    if (
      sameEventSet(eventTypes, ['DEVICE_CHANGE']) &&
      !/\bnew device\b|\bdevice after\b|\bdevice before\b|\bold device\b/.test(text)
    ) {
      return 'f.mins_since_device_change';
    }
    if (sameEventSet(eventTypes, ['PASSWORD_RESET']) && !/\bmethod\b|\bhow\b/.test(text)) {
      return 'f.mins_since_reset';
    }
    if (
      sameEventSet(eventTypes, ['LOGIN']) &&
      (/\bminutes?\b|\bsince\b|\blatest\b|\blast\b|\bago\b/.test(text))
    ) {
      if (/\bfailed\b|\bunsuccessful\b|\bsuccess equals false\b/.test(text)) return 'f.mins_since_fail';
      if (/\bsucceeded\b|\bsuccessful\b|\bworked\b|\bsuccess equals true\b|\blogged in\b/.test(text)) {
        return 'f.mins_since_login';
      }
    }
    if (
      sameEventSet(eventTypes, OUTGOING_TYPES) &&
      (/\bminutes?\b|\bsince\b|\blast outgoing\b|\blatest\b|\bago\b/.test(text))
    ) {
      return 'f.mins_since_out';
    }
  }

  // 3. Latest earlier field features
  if (windowMinutes === null && /\blatest\b|\blast\b|\bmost recent\b/.test(text)) {
    if (/\bmemo\b/.test(text)) {
      if (sameEventSet(eventTypes, ['TRANSFER', 'MFS_CASHOUT'])) return 'f.last_out_memo';
      if (sameEventSet(eventTypes, ['TRANSFER'])) return 'f.last_memo';
    }
    if (/\bmethod\b|\bhow .* reset\b/.test(text) && sameEventSet(eventTypes, ['PASSWORD_RESET'])) {
      return 'f.last_reset_method';
    }
    if (/\bnew device\b|\bdevice after\b/.test(text) && sameEventSet(eventTypes, ['DEVICE_CHANGE'])) {
      return 'f.new_device';
    }
  }

  // 4. Windowed f.* features
  if (windowMinutes !== null) {
    const includeCurrent =
      /\bincluding (?:this|the current)\b|\bcounting this\b|\b(?:current|this) (?:event|transfer|payment|cash-?out|one) (?:also )?counts\b|\balso counts\b|\bwith this one\b/.test(
        text,
      );

    let metric: FeatureSpecEntry['metric'] = 'count';
    let distinctTarget: string | undefined;

    if (/\b(?:different|distinct|unique)\b/.test(text)) {
      metric = 'distinct';
      if (/\bagents?\b/.test(text)) distinctTarget = 'agent_id';
      else if (/\bdevices?\b/.test(text)) distinctTarget = 'device_id';
      else if (/\bcustomers?\b|\bpeople\b|\bpersons?\b/.test(text)) distinctTarget = 'customer.id';
      else if (/\baccounts?\b|\bsenders?\b|\bpayers?\b/.test(text)) distinctTarget = 'account_id';
    } else if (/\b(?:largest|highest|maximum|biggest)\b/.test(text)) {
      metric = 'max';
    } else if (/\b(?:sum|total)\b/.test(text)) {
      metric = 'sum';
    }

    let filter: string | undefined;
    if (/\bfailed\b|\bfail\b|\bunsuccessful\b|\bsuccess equals false\b/.test(text)) {
      filter = 'success_false';
    } else if (/\bat least 10000\b|\b10000 taka or more\b|\b10000 or more\b/.test(text)) {
      filter = 'amount_gte_10000';
    } else if (/\bat most 100\b|\b100 taka or less\b|\bno more than 100\b|\b100 or less\b/.test(text)) {
      filter = 'amount_lte_100';
    } else if (/\bnever paid before\b|\bnew payees?\b|\bfirst_seen is missing\b/.test(text)) {
      filter = 'first_seen_missing';
    }

    const groupingKey = detectGroupingKey(text, eventTypes);

    if (groupingKey !== null && eventTypes.length > 0) {
      const match = FEATURE_SPEC_ENTRIES.find(
        (entry) =>
          entry.metric === metric &&
          entry.windowMinutes === windowMinutes &&
          entry.includeCurrent === includeCurrent &&
          entry.groupingKey === groupingKey &&
          entry.filter === filter &&
          entry.distinctTarget === distinctTarget &&
          sameEventSet(entry.eventTypes, eventTypes),
      );
      if (match) {
        return match.keyword;
      }
      // Valid English windowed concept NOT in §2 Keyword Table -> compiles to missing fact!
      return `__missing__.window_${metric}_${windowMinutes}m`;
    }
  }

  // 5. Event fields (event.<path>)
  if (/\b(?:customer'?s )?average monthly outgoing\b/.test(text)) return 'event.customer.avg_monthly_out';
  if (/\b(?:customer'?s )?account age\b|\bdays since (?:the )?(?:customer'?s )?account was opened\b/.test(text)) return 'event.customer.account_age_days';
  if (/\bdays since (?:the )?customer was last active\b|\blast active days\b/.test(text)) return 'event.customer.last_active_days';
  if (/\b(?:customer'?s )?(?:usual city|home geo|home city|home district)\b/.test(text)) return 'event.customer.home_geo';
  if (/\b(?:customer'?s )?age band\b/.test(text)) return 'event.customer.age_band';
  if (/\b(?:customer'?s )?segment\b/.test(text)) return 'event.customer.segment';
  if (/\bcustomer(?:'s)? id\b/.test(text)) return 'event.customer.id';

  if (/\b(?:payee'?s|counterparty(?:'s)?) account\b/.test(text)) return 'event.counterparty.account_id';
  if (/\b(?:payee'?s|counterparty(?:'s)?) bank\b/.test(text)) return 'event.counterparty.bank';
  if (/\b(?:payee'?s|counterparty(?:'s)?) name\b/.test(text)) return 'event.counterparty.name';
  if (/\bdate (?:this|the) customer first paid this payee\b|\bwhen (?:the )?customer first paid\b/.test(text)) return 'event.counterparty.first_seen';

  if (/\bbeneficiary(?:'s)? account\b|\baccount saved as a payee\b/.test(text)) return 'event.beneficiary.account_id';
  if (/\bsaved payee'?s bank\b|\bbeneficiary(?:'s)? bank\b/.test(text)) return 'event.beneficiary.bank';
  if (/\bsaved payee'?s name\b|\bbeneficiary(?:'s)? name\b/.test(text)) return 'event.beneficiary.name';

  if (/\bmerchant(?:'s)? category\b|\bwhat the merchant sells\b/.test(text)) return 'event.merchant.category';
  if (/\bmerchant(?:'s)? country\b/.test(text)) return 'event.merchant.country';
  if (/\bmerchant(?:'s)? id\b|\bthe merchant\b/.test(text)) return 'event.merchant.id';

  if (/\bentry mode\b|\bhow the card was used\b/.test(text)) return 'event.entry_mode';
  if (/\bcard(?: id| used)?\b/.test(text)) return 'event.card_id';
  if (/\bmfs agent\b|\bagent(?: id)?\b/.test(text)) return 'event.agent_id';
  if (/\bbiller category\b|\bkind of bill\b|\bbill category\b/.test(text)) return 'event.biller_category';
  if (/\bsource country\b|\bwhere the remittance came from\b/.test(text)) return 'event.source_country';
  if (/\bsalary source\b|\bwho paid the salary\b/.test(text)) return 'event.source';
  if (/\btransfer rail\b|\brail\b/.test(text)) return 'event.rail';
  if (/\bmemo\b|\bfree text\b/.test(text)) return 'event.memo';
  if (/\bwhere this event was made\b|\b(?:event'?s |transaction )?(?:geo|city or district|location)\b/.test(text)) return 'event.geo';
  if (/\bdevice before the change\b|\bold device\b/.test(text)) return 'event.old_device_id';
  if (/\bdevice after the change\b|\bnew device\b/.test(text)) return 'event.new_device_id';
  if (/\bdevice(?: used| id)?\b/.test(text)) return 'event.device_id';
  if (/\bhow the password was reset\b|\b(?:password )?reset method\b/.test(text)) return 'event.method';
  if (/\bwhether the login (?:worked|succeeded)\b|\blogin (?:worked|succeeded)\b/.test(text)) return 'event.success';
  if (/\breferenced seq\b|\bseq of the earlier event\b/.test(text)) return 'event.ref_seq';
  if (/\b(?:analyst )?verdict\b/.test(text)) return 'event.verdict';
  if (/\b(?:the )?(?:transaction |payment |transfer )?amount\b/.test(text)) return 'event.amount';
  if (/\b(?:the )?(?:event )?type\b/.test(text) || /^(?:the |this )?event$/.test(text)) return 'event.type';
  if (/\b(?:the )?(?:customer'?s )?account(?: id)?\b/.test(text) && !/\bcustomer'?s\s+(?!account)/.test(text)) return 'event.account_id';
  if (/^(?:the )?customer(?:'s)? id$/.test(text) || /^the customer$/.test(text)) return 'event.customer.id';

  // 6. Explicit non-table risk/external concepts -> missing fact per Rule Language §1.6.5
  if (
    /\b(?:risk|fraud|credit|trust|velocity|anomaly) score\b|\bexternal\b|\bwatchlist\b|\bsanctions\b|\bip address\b|\bdevice fingerprint\b|\bbilling address\b|\bemail\b|\bphone number\b/.test(
      text,
    )
  ) {
    return `__missing__.${text.replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`;
  }

  return null;
}
