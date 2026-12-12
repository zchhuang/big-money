import { describe, expect, it } from 'vitest';

import { reconcileValue } from './reconciliation';
import {
  holdingValue,
  previousWeekday,
  roundHalfAwayFromZero,
} from './valuation';

const usd = { code: 'USD', scale: 2 };

describe('roundHalfAwayFromZero', () => {
  it('rounds half a cent away from zero on both signs', () => {
    // 25.005 at scale 3 to cents.
    expect(roundHalfAwayFromZero(25005n, 3, 2)).toBe(2501n);
    expect(roundHalfAwayFromZero(-25005n, 3, 2)).toBe(-2501n);
    expect(roundHalfAwayFromZero(25004n, 3, 2)).toBe(2500n);
    expect(roundHalfAwayFromZero(-25004n, 3, 2)).toBe(-2500n);
  });

  it('pads a value with fewer decimals than the target', () => {
    expect(roundHalfAwayFromZero(7n, 0, 2)).toBe(700n);
  });
});

describe('holdingValue', () => {
  it('multiplies exactly, then rounds once to cents', () => {
    // 12.5 × 101.25 = 1,265.625 → 1,265.63.
    expect(
      holdingValue(
        { units: '125', scale: 1 },
        { code: 'USD', units: '10125', scale: 2 },
        'long',
        usd,
      ),
    ).toEqual({ ...usd, minor: '126563' });
  });

  it('is negative for a short position', () => {
    expect(
      holdingValue(
        { units: '5', scale: 1 },
        { code: 'USD', units: '4001', scale: 2 },
        'short',
        usd,
      ),
    ).toEqual({ ...usd, minor: '-2001' });
  });

  it('is unknown for a price in another currency', () => {
    expect(
      holdingValue(
        { units: '1', scale: 0 },
        { code: 'EUR', units: '100', scale: 2 },
        'long',
        usd,
      ),
    ).toBeNull();
  });
});

describe('reconcileValue', () => {
  const total = { ...usd, minor: '10000' };
  const brokerAsOf = '2026-12-11T12:00:00Z';

  it('reconciles within one cent per holding', () => {
    expect(
      reconcileValue(
        {
          total,
          asOf: brokerAsOf,
          holdings: 3,
          unknownValues: 0,
          holdingBreaks: 0,
        },
        { current: { ...usd, minor: '10003' }, asOf: brokerAsOf },
      ),
    ).toEqual({
      status: 'reconciled',
      brokerTotal: { ...usd, minor: '10003' },
      brokerAsOf,
      difference: { ...usd, minor: '-3' },
      tolerance: { ...usd, minor: '3' },
      holdingBreaks: 0,
    });
  });

  it('is unreconciled past the tolerance, with the difference', () => {
    expect(
      reconcileValue(
        {
          total,
          asOf: brokerAsOf,
          holdings: 3,
          unknownValues: 0,
          holdingBreaks: 0,
        },
        { current: { ...usd, minor: '10004' }, asOf: brokerAsOf },
      ),
    ).toMatchObject({
      status: 'unreconciled',
      difference: { ...usd, minor: '-4' },
    });
  });

  it("is unreconciled when a holding is off the broker's own value", () => {
    expect(
      reconcileValue(
        {
          total,
          asOf: brokerAsOf,
          holdings: 3,
          unknownValues: 0,
          holdingBreaks: 1,
        },
        { current: total, asOf: brokerAsOf },
      ),
    ).toMatchObject({ status: 'unreconciled', holdingBreaks: 1 });
  });

  it('is not checked without a broker total, another currency, or unknown values', () => {
    const valued = {
      total,
      asOf: brokerAsOf,
      holdings: 3,
      unknownValues: 0,
      holdingBreaks: 0,
    };
    expect(reconcileValue(valued, undefined)).toEqual({
      status: 'not-checked',
      reason: 'no-broker-total',
    });
    expect(
      reconcileValue(valued, {
        current: { code: 'EUR', scale: 2, minor: '10000' },
        asOf: brokerAsOf,
      }),
    ).toEqual({ status: 'not-checked', reason: 'currency-mismatch' });
    expect(
      reconcileValue(
        { ...valued, unknownValues: 1 },
        { current: total, asOf: brokerAsOf },
      ),
    ).toEqual({ status: 'not-checked', reason: 'values-unknown' });
  });

  it('is not checked against a broker total more than a day from the holdings', () => {
    const valued = {
      total,
      asOf: brokerAsOf,
      holdings: 3,
      unknownValues: 0,
      holdingBreaks: 0,
    };
    const dayAndASecond = '2026-12-10T11:59:59Z';
    expect(
      reconcileValue(valued, { current: total, asOf: dayAndASecond }),
    ).toEqual({
      status: 'not-checked',
      reason: 'broker-total-stale',
      brokerAsOf: dayAndASecond,
    });
    expect(
      reconcileValue(valued, { current: total, asOf: '2026-12-12T12:00:00Z' }),
    ).toMatchObject({ status: 'reconciled' });
  });
});

describe('previousWeekday', () => {
  it('is the weekday before, skipping the weekend', () => {
    expect(previousWeekday('2026-12-15')).toBe('2026-12-14'); // Tuesday
    expect(previousWeekday('2026-12-14')).toBe('2026-12-11'); // Monday
    expect(previousWeekday('2026-12-13')).toBe('2026-12-11'); // Sunday
  });
});
