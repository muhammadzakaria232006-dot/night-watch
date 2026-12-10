import { describe, expect, it } from 'vitest';
import { compileRuleset } from '../../rules/rule-compiler.js';
import { parseEnglishRuleText } from '../../rules/rule-parser.js';
import { RuleCompilationError } from '../../utils/errors.js';

describe('English rule parser & compiler', () => {
  it('compiles Night 0 R-1 and R-2 rules to exact official ASTs', () => {
    const r2 = compileRuleset({
      version: 'R-2',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-ATO-02',
          priority: 10,
          enabled: true,
          text: "Decline it as an account takeover and freeze the account when three things come together: the customer's latest SIM swap was 60 minutes ago or less, it's a transfer to a payee this customer has never paid before, and either the amount is at least 50000 Taka or this account already made at least 1 outgoing payment (a transfer, MFS cash-out, card payment or bill payment) in the 10 minutes before this one. Once that matches, don't check any further rules.",
        },
        {
          id: 'R-ATO-03',
          priority: 20,
          enabled: true,
          text: 'If the customer has failed to log in 2 or more times in the 45 minutes before this event, and their SIM was swapped 60 minutes ago or less, hold it for the analysts as an account takeover, and keep checking the rest.',
        },
      ],
    });

    expect(r2.rules[0]).toEqual({
      id: 'R-ATO-02',
      priority: 10,
      enabled: true,
      when: {
        all: [
          { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
          { fact: 'counterparty.is_new', op: 'eq', value: true },
          {
            any: [
              { fact: 'event.amount', op: 'gte', value: 50000 },
              { fact: 'f.out_count_10m', op: 'gte', value: 1 },
            ],
          },
        ],
      },
      then: { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER', freeze: true },
      stop: true,
    });

    expect(r2.rules[1]).toEqual({
      id: 'R-ATO-03',
      priority: 20,
      enabled: true,
      when: {
        all: [
          { fact: 'f.failed_logins_45m', op: 'gte', value: 2 },
          { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
        ],
      },
      then: { decision: 'HOLD', reason: 'ACCOUNT_TAKEOVER', freeze: false },
      stop: false,
    });

    expect(r2.enabledFactKeys.sort()).toEqual([
      'counterparty.is_new',
      'f.failed_logins_45m',
      'f.mins_since_sim_swap',
      'f.out_count_10m',
    ]);
  });

  it('compiles Night 0 R-1 wording variant cleanly', () => {
    const parsed = parseEnglishRuleText(
      "If the customer's SIM was swapped 60 minutes ago or less, and it's a transfer to a payee they have never paid before, and on top of both of those either the amount is 50000 Taka or more or the account has already sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one, then decline it as an account takeover, freeze the account, and don't check any further rules.",
    );
    expect(parsed.when).toEqual({
      all: [
        { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
        { fact: 'counterparty.is_new', op: 'eq', value: true },
        {
          any: [
            { fact: 'event.amount', op: 'gte', value: 50000 },
            { fact: 'f.out_count_10m', op: 'gte', value: 1 },
          ],
        },
      ],
    });
    expect(parsed.then).toEqual({ decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER', freeze: true });
    expect(parsed.stop).toBe(true);
  });

  it('handles contains_any, in, not_in, is_missing, empty lists, and negation groups', () => {
    const r1 = parseEnglishRuleText(
      'If it is not the case that both the memo contains any of these, ignoring case: "invest", "bonus" and the merchant\'s country is none of these: "BD", then hold it for the analysts as a social engineering scam, and keep checking the rest.',
    );
    expect(r1.when).toEqual({
      not: {
        all: [
          { fact: 'event.memo', op: 'contains_any', value: ['invest', 'bonus'] },
          { fact: 'event.merchant.country', op: 'not_in', value: ['BD'] },
        ],
      },
    });
    expect(r1.then).toEqual({ decision: 'HOLD', reason: 'SOCIAL_ENGINEERING_SCAM', freeze: false });
    expect(r1.stop).toBe(false);

    const r2 = parseEnglishRuleText(
      'If the memo is missing or null, and all of an empty list of conditions are met, which is always true, then approve it with no fraud reason, and don\'t check any further rules.',
    );
    expect(r2.when).toEqual({
      all: [
        { fact: 'event.memo', op: 'is_missing', value: null },
        { all: [] },
      ],
    });
    expect(r2.then).toEqual({ decision: 'APPROVE', reason: 'NONE', freeze: false });
    expect(r2.stop).toBe(true);
  });

  it('handles plain enum phrases and explicit typed literals', () => {
    const r1 = parseEnglishRuleText(
      'If all of these: the customer is aged 60 or more, sent by RTGS, and whether the payee is new equals the number 1, then decline it as a dormant reactivation, and keep checking the rest.',
    );
    expect(r1.when).toEqual({
      all: [
        { fact: 'event.customer.age_band', op: 'eq', value: '60+' },
        { fact: 'event.rail', op: 'eq', value: 'RTGS' },
        { fact: 'counterparty.is_new', op: 'eq', value: 1 },
      ],
    });

    const r2 = parseEnglishRuleText(
      'If the amount is not equal to the string "7000" and the customer is elderly, then hold it as card testing, and don\'t check any further rules.',
    );
    expect(r2.when).toEqual({
      all: [
        { fact: 'event.amount', op: 'neq', value: '7000' },
        { fact: 'event.customer.segment', op: 'eq', value: 'ELDERLY' },
      ],
    });
  });

  it('handles inner amount filters and inclusive vs exclusive features', () => {
    const rDevBig = parseEnglishRuleText(
      'If the number of earlier transfers or MFS cash-outs of the same device whose amount is at least 10000 Taka in the 60 minutes before this event is 2 or more, then decline it as mule activity, and don\'t check any further rules.',
    );
    expect(rDevBig.when).toEqual({ fact: 'f.dev_big_60m', op: 'gte', value: 2 });

    const rSmallCard = parseEnglishRuleText(
      'If the same card has 3 or more earlier card payments of at most 100 Taka in the 10 minutes before this event, then hold it as card testing, and keep checking the rest.',
    );
    expect(rSmallCard.when).toEqual({ fact: 'f.small_card_10m', op: 'gte', value: 3 });

    const rIncSum = parseEnglishRuleText(
      'If the sum of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) of the same account in the 30 minutes before this event including this one is more than 100000 Taka, then hold it as mule activity, and keep checking the rest.',
    );
    expect(rIncSum.when).toEqual({ fact: 'f.out_sum_30m_inc', op: 'gt', value: 100000 });
  });

  it('compiles non-table concepts to missing fact without failing and excludes them from enabledFactKeys', () => {
    const compiled = compileRuleset({
      version: 'R-X',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [
        {
          id: 'R-UNK',
          priority: 1,
          enabled: true,
          text: "If the customer's external risk score is more than 70, then decline it as account takeover, and don't check any further rules.",
        },
        {
          id: 'R-WIN',
          priority: 2,
          enabled: true,
          text: 'If the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 5 minutes before this one is 2 or more, then hold it as mule activity, and keep checking the rest.',
        },
      ],
    });
    expect(compiled.rules).toHaveLength(2);
    expect(compiled.enabledFactKeys).toEqual([]);
  });

  it('throws RuleCompilationError on malformed or forbidden outcomes', () => {
    expect(() =>
      parseEnglishRuleText('If the amount is 500 or more, approve it with no fraud reason.'),
    ).toThrow(RuleCompilationError);

    expect(() =>
      parseEnglishRuleText(
        'If the amount is 500 or more, hold it as mule activity, freeze the account, and keep checking the rest.',
      ),
    ).toThrow(RuleCompilationError);
  });

  it('compiles diverse built-in facts and f.* features accurately', () => {
    const muleRule = parseEnglishRuleText(
      'If all of these: the event is one of transfer or MFS cash-out, the number of different accounts among earlier transfers to the same payee in the 60 minutes before this event including this one is 3 or more, and the total amount of earlier transfers from the same account to new payees in the 90 minutes before this event is at least 100000 Taka, then decline it as mule activity, freeze the account, and don\'t check any further rules.',
    );
    expect(muleRule.when).toEqual({
      all: [
        { fact: 'event.type', op: 'in', value: ['TRANSFER', 'MFS_CASHOUT'] },
        { fact: 'f.senders_to_cp_60m', op: 'gte', value: 3 },
        { fact: 'f.out_new_sum_90m', op: 'gte', value: 100000 },
      ],
    });

    const benRule = parseEnglishRuleText(
      'If the payee was added as a beneficiary 15 minutes ago or less, and whether geo is the customer\'s home is false, then hold it for the analysts as a social engineering scam, and keep checking the rest.',
    );
    expect(benRule.when).toEqual({
      all: [
        { fact: 'counterparty.mins_since_beneficiary_add', op: 'lte', value: 15 },
        { fact: 'txn.geo_is_home', op: 'eq', value: false },
      ],
    });
  });
});
