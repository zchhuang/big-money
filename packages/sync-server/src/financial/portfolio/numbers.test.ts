import { describe, expect, it } from 'vitest';

import {
  decimalToPrice,
  decimalToQuantity,
  normalizeQuantity,
  validatePrice,
  validateQuantity,
} from './numbers';

describe('exact quantities and prices', () => {
  it.each([
    ['10', { units: '10', scale: 0 }],
    ['10.50', { units: '105', scale: 1 }],
    ['0.000000001', { units: '1', scale: 9 }],
    ['-2.25', { units: '-225', scale: 2 }],
    ['-0', { units: '0', scale: 0 }],
    ['0.000', { units: '0', scale: 0 }],
    // What String() prints for small and large doubles.
    ['9.5e-7', { units: '95', scale: 8 }],
    ['1e-9', { units: '1', scale: 9 }],
    // Up to eighteen decimals, as some crypto assets carry.
    ['0.000000000000000001', { units: '1', scale: 18 }],
    ['1.234567890123456789', { units: '1234567890123456789', scale: 18 }],
    ['1e-18', { units: '1', scale: 18 }],
    ['-2.5E+3', { units: '-2500', scale: 0 }],
    ['1.25e1', { units: '125', scale: 1 }],
  ])('reads %s exactly at its smallest scale', (decimal, expected) => {
    expect(decimalToQuantity(decimal)).toEqual(expected);
  });

  it('reads a price with up to eighteen decimals in its currency', () => {
    expect(decimalToPrice('0.000012345678901234', 'USD')).toEqual({
      code: 'USD',
      units: '12345678901234',
      scale: 18,
    });
  });

  it.each([
    // What String() gives for a double that is not the decimal it looks like.
    ['0.0000000000000000001', 'financial-precision-loss'],
    ['1.0000000000000000001', 'financial-precision-loss'],
    ['1e-19', 'financial-precision-loss'],
    ['1e', 'invalid-financial-decimal'],
    ['1e+999', 'invalid-financial-decimal'],
    ['NaN', 'invalid-financial-decimal'],
    ['', 'invalid-financial-decimal'],
    ['1.', 'invalid-financial-decimal'],
    ['9'.repeat(41), 'invalid-financial-decimal'],
  ])('refuses the quantity %s', (decimal, reason) => {
    expect(() => decimalToQuantity(decimal)).toThrow(reason);
  });

  it('refuses a price past eighteen decimals or with a bad currency code', () => {
    expect(() => decimalToPrice('1.0000000000000000001', 'USD')).toThrow(
      'financial-precision-loss',
    );
    expect(() => decimalToPrice('1', 'usd')).toThrow(
      'invalid-financial-currency',
    );
  });

  it.each([
    { units: '1', scale: 19 },
    { units: '1', scale: -1 },
    { units: '1', scale: 1.5 },
    { units: '01', scale: 0 },
    { units: '1.5', scale: 0 },
    { units: '-0', scale: 0 },
  ])('refuses the stored quantity %j', quantity => {
    expect(() => validateQuantity(quantity)).toThrow(
      'invalid-financial-quantity',
    );
  });

  it('counts digits, not the sign, against the length limit', () => {
    expect(() =>
      validateQuantity({ units: `-${'9'.repeat(40)}`, scale: 0 }),
    ).not.toThrow();
    expect(() => validateQuantity({ units: '9'.repeat(41), scale: 0 })).toThrow(
      'invalid-financial-quantity',
    );
  });

  it('refuses a negative stored price', () => {
    expect(() => validatePrice({ code: 'USD', units: '-1', scale: 0 })).toThrow(
      'invalid-financial-price',
    );
    expect(() =>
      validatePrice({ code: 'USD', units: '0', scale: 0 }),
    ).not.toThrow();
  });

  it('refuses a stored price with too many decimals', () => {
    expect(() => validatePrice({ code: 'USD', units: '1', scale: 19 })).toThrow(
      'invalid-financial-price',
    );
    expect(() =>
      validatePrice({ code: 'USD', units: '1', scale: 18 }),
    ).not.toThrow();
  });
});

it('keeps a zero written with decimals a zero', () => {
  expect(normalizeQuantity({ units: '0', scale: 3 })).toEqual({
    units: '0',
    scale: 0,
  });
});
