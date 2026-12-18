import { describe, expect, it } from 'vitest';

import {
  gainSince,
  readPurchase,
  valueAdjustment,
  writePurchase,
} from './propertyValue';

describe('valueAdjustment', () => {
  it('adds the difference to what the account held on the day', () => {
    expect(
      valueAdjustment({
        accountId: 'house',
        date: '2026-12-01',
        value: 52_000_000,
        balanceOn: 50_000_000,
        notes: 'Estimated value',
      }),
    ).toEqual({
      account: 'house',
      date: '2026-12-01',
      amount: 2_000_000,
      cleared: true,
      notes: 'Estimated value',
    });
  });
  it('takes value off when the estimate falls', () => {
    expect(
      valueAdjustment({
        accountId: 'house',
        date: '2026-12-01',
        value: 45_000_000,
        balanceOn: 50_000_000,
        notes: '',
      })?.amount,
    ).toBe(-5_000_000);
  });
  it('adds nothing when the value is the same', () => {
    expect(
      valueAdjustment({
        accountId: 'house',
        date: '2026-12-01',
        value: 50_000_000,
        balanceOn: 50_000_000,
        notes: '',
      }),
    ).toBeNull();
  });
});

describe('purchase', () => {
  it('reads back what was written', () => {
    const purchase = { price: 40_000_000, date: '2019-06-14' };
    expect(readPurchase(writePurchase(purchase))).toEqual(purchase);
  });
  it('reads nothing from an empty, broken or wrong preference', () => {
    expect(readPurchase(undefined)).toBeNull();
    expect(readPurchase('')).toBeNull();
    expect(readPurchase('{')).toBeNull();
    expect(readPurchase('{"price":"a","date":"2019-06-14"}')).toBeNull();
    expect(readPurchase('{"price":-1,"date":"2019-06-14"}')).toBeNull();
    expect(readPurchase('{"price":100,"date":"June"}')).toBeNull();
  });
  it('keeps a price without a date', () => {
    expect(readPurchase(writePurchase({ price: 100, date: null }))).toEqual({
      price: 100,
      date: null,
    });
  });
});

describe('gainSince', () => {
  it('is the value less the price, and its share of the price', () => {
    expect(gainSince({ price: 40_000_000, date: null }, 50_000_000)).toEqual({
      amount: 10_000_000,
      percent: 25,
    });
    expect(gainSince({ price: 40_000_000, date: null }, 30_000_000)).toEqual({
      amount: -10_000_000,
      percent: -25,
    });
  });
  it('has no share of a price of 0', () => {
    expect(gainSince({ price: 0, date: null }, 100)).toEqual({
      amount: 100,
      percent: null,
    });
  });
});
