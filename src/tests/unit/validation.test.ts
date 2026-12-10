import { describe, expect, it } from 'vitest';
import { ApiError } from '../../utils/errors.js';
import { validateEventPayload } from '../../validators/event.validator.js';

function baseCustomer() {
  return {
    id: 'C-113',
    segment: 'SALARIED',
    age_band: '26-35',
    account_age_days: 1460,
    last_active_days: 1,
    avg_monthly_out: 30000,
    home_geo: 'Rajshahi',
  };
}

function baseTransfer() {
  return {
    session_id: 'S-014',
    seq: 6,
    type: 'TRANSFER',
    ts: '2026-12-10T23:20:00+06:00',
    received_at: '2026-12-10T23:20:03+06:00',
    customer: baseCustomer(),
    account_id: 'A-113',
    amount: 15000,
    rail: 'NPSB',
    device_id: 'D-ff02',
    geo: 'Dhaka',
    counterparty: {
      account_id: 'X-771',
      bank: 'Eastern Bank',
      name: 'Rakib Traders',
      first_seen: null,
    },
    memo: 'invest bonus',
  };
}

function expectApiError(fn: () => unknown, status: number, code: string) {
  try {
    fn();
    expect.fail(`Expected ApiError(${status}, ${code}) but succeeded`);
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.statusCode).toBe(status);
    expect(apiErr.errorCode).toBe(code);
  }
}

describe('event payload validation', () => {
  it('accepts all 15 valid event types and ignores unknown fields', () => {
    const validPayloads: Record<string, unknown>[] = [
      {
        session_id: 'S-1',
        seq: 1,
        type: 'SESSION_START',
        ts: '2026-12-10T22:30:00+06:00',
        received_at: '2026-12-10T22:30:00+06:00',
        extra_root: 123,
        config: {
          night_start: '2026-12-10T22:30:00+06:00',
          night_end: '2026-12-11T04:00:00+06:00',
          hold_capacity_per_hour: 5,
          gap_timeout_ms: 1500,
          accounts: [{ account_id: 'A-1', customer_id: 'C-1', balance: 50000 }],
          rules: { version: 'R-1', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
        },
      },
      {
        session_id: 'S-1',
        seq: 2,
        type: 'LOGIN',
        ts: '2026-12-10T22:31:00+06:00',
        received_at: '2026-12-10T22:31:01+06:00',
        customer: baseCustomer(),
        device_id: 'D-1',
        geo: 'Dhaka',
        success: false,
      },
      {
        session_id: 'S-1',
        seq: 3,
        type: 'SIM_SWAP',
        ts: '2026-12-10T22:32:00+06:00',
        received_at: '2026-12-10T22:32:00+06:00',
        customer: baseCustomer(),
      },
      {
        session_id: 'S-1',
        seq: 4,
        type: 'DEVICE_CHANGE',
        ts: '2026-12-10T22:33:00+06:00',
        received_at: '2026-12-10T22:33:00+06:00',
        customer: baseCustomer(),
        old_device_id: 'D-1',
        new_device_id: 'D-2',
      },
      {
        session_id: 'S-1',
        seq: 5,
        type: 'PASSWORD_RESET',
        ts: '2026-12-10T22:34:00+06:00',
        received_at: '2026-12-10T22:34:00+06:00',
        customer: baseCustomer(),
        device_id: 'D-2',
        method: 'SMS_OTP',
      },
      {
        session_id: 'S-1',
        seq: 6,
        type: 'BENEFICIARY_ADD',
        ts: '2026-12-10T22:35:00+06:00',
        received_at: '2026-12-10T22:35:00+06:00',
        customer: baseCustomer(),
        beneficiary: { account_id: 'X-1', bank: 'BRAC', name: 'A' },
      },
      baseTransfer(),
      {
        session_id: 'S-1',
        seq: 8,
        type: 'MFS_CASHOUT',
        ts: '2026-12-10T22:36:00+06:00',
        received_at: '2026-12-10T22:36:00+06:00',
        customer: baseCustomer(),
        account_id: 'A-1',
        amount: 5000,
        agent_id: 'AG-1',
        geo: 'Dhaka',
      },
      {
        session_id: 'S-1',
        seq: 9,
        type: 'CARD_TXN',
        ts: '2026-12-10T22:37:00+06:00',
        received_at: '2026-12-10T22:37:00+06:00',
        customer: baseCustomer(),
        account_id: 'A-1',
        amount: 200,
        card_id: 'CARD-1',
        merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' },
        entry_mode: 'POS',
      },
      {
        session_id: 'S-1',
        seq: 10,
        type: 'BILL_PAY',
        ts: '2026-12-10T22:38:00+06:00',
        received_at: '2026-12-10T22:38:00+06:00',
        customer: baseCustomer(),
        account_id: 'A-1',
        amount: 1200,
        biller_category: 'ELECTRICITY',
      },
      {
        session_id: 'S-1',
        seq: 11,
        type: 'SALARY_CREDIT',
        ts: '2026-12-10T22:39:00+06:00',
        received_at: '2026-12-10T22:39:00+06:00',
        customer: baseCustomer(),
        account_id: 'A-1',
        amount: 45000,
        source: 'Acme Ltd',
      },
      {
        session_id: 'S-1',
        seq: 12,
        type: 'REMITTANCE_IN',
        ts: '2026-12-10T22:40:00+06:00',
        received_at: '2026-12-10T22:40:00+06:00',
        customer: baseCustomer(),
        account_id: 'A-1',
        amount: 80000,
        source_country: 'MY',
      },
      {
        session_id: 'S-1',
        seq: 13,
        type: 'RULES_UPDATE',
        ts: '2026-12-10T22:41:00+06:00',
        received_at: '2026-12-10T22:41:00+06:00',
        rules: { version: 'R-2', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
      },
      {
        session_id: 'S-1',
        seq: 14,
        type: 'ANALYST_VERDICT',
        ts: '2026-12-10T22:42:00+06:00',
        received_at: '2026-12-10T22:42:00+06:00',
        ref_seq: 6,
        verdict: 'FRAUD',
      },
      {
        session_id: 'S-1',
        seq: 15,
        type: 'SESSION_END',
        ts: '2026-12-10T22:43:00+06:00',
        received_at: '2026-12-10T22:43:00+06:00',
      },
    ];

    for (const payload of validPayloads) {
      expect(() => validateEventPayload(payload)).not.toThrow();
    }
  });

  it('allows optional memo to be omitted, null, or empty string, and rejects non-string memo', () => {
    const noMemo = baseTransfer();
    delete (noMemo as Record<string, unknown>).memo;
    expect(() => validateEventPayload(noMemo)).not.toThrow();

    const nullMemo = { ...baseTransfer(), memo: null };
    expect(() => validateEventPayload(nullMemo)).not.toThrow();

    const emptyMemo = { ...baseTransfer(), memo: '' };
    expect(() => validateEventPayload(emptyMemo)).not.toThrow();

    const badMemo = { ...baseTransfer(), memo: 42 };
    expectApiError(() => validateEventPayload(badMemo), 400, 'INVALID_FIELD');
  });

  it('enforces counterparty.first_seen key presence while allowing null or valid YYYY-MM-DD', () => {
    const missingKey = baseTransfer();
    delete (missingKey.counterparty as Record<string, unknown>).first_seen;
    expectApiError(() => validateEventPayload(missingKey), 400, 'MISSING_FIELD');

    const withDate = baseTransfer();
    withDate.counterparty.first_seen = '2026-12-01';
    expect(() => validateEventPayload(withDate)).not.toThrow();

    const badDate = baseTransfer();
    badDate.counterparty.first_seen = '2026-02-30';
    expectApiError(() => validateEventPayload(badDate), 400, 'INVALID_FIELD');
  });

  it('rejects missing, null, unknown types, and invalid values with exact 400 codes', () => {
    const noAmount = baseTransfer();
    delete (noAmount as Record<string, unknown>).amount;
    expectApiError(() => validateEventPayload(noAmount), 400, 'MISSING_FIELD');

    const nullGeo = { ...baseTransfer(), geo: null };
    expectApiError(() => validateEventPayload(nullGeo), 400, 'MISSING_FIELD');

    const unknownType = { ...baseTransfer(), type: 'WIRE_TRANSFER' };
    expectApiError(() => validateEventPayload(unknownType), 400, 'UNKNOWN_TYPE');

    const zeroAmount = { ...baseTransfer(), amount: 0 };
    expectApiError(() => validateEventPayload(zeroAmount), 400, 'INVALID_FIELD');

    const floatAmount = { ...baseTransfer(), amount: 150.5 };
    expectApiError(() => validateEventPayload(floatAmount), 400, 'INVALID_FIELD');

    const badRail = { ...baseTransfer(), rail: 'SWIFT' };
    expectApiError(() => validateEventPayload(badRail), 400, 'INVALID_FIELD');

    const badTs = { ...baseTransfer(), ts: '2026-12-10T23:20:00Z' };
    expectApiError(() => validateEventPayload(badTs), 400, 'INVALID_FIELD');
  });

  it('accepts >53-bit bigint amounts cleanly', () => {
    const huge = { ...baseTransfer(), amount: 9007199254740999n };
    const validated = validateEventPayload(huge);
    expect(validated.type === 'TRANSFER' && validated.amount).toBe(9007199254740999n);
  });
});
