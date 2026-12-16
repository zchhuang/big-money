import { validateCurrency } from '#financial/money';

import type { Price, Quantity } from './models';

// Eighteen decimals for both, as some crypto assets carry. The W5 plan said
// 9 and 10; raised on 2026-12-11 because one finer position would otherwise
// drop its account's whole snapshot (ARCHITECTURE_LEDGER L013).
const MAX_QUANTITY_SCALE = 18;
const MAX_PRICE_SCALE = 18;
const MAX_DIGITS = 40;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function isScale(scale: unknown, max: number): scale is number {
  return (
    typeof scale === 'number' &&
    Number.isInteger(scale) &&
    scale >= 0 &&
    scale <= max
  );
}
function isUnits(units: unknown): units is string {
  return (
    typeof units === 'string' &&
    /^(0|-?[1-9]\d*)$/.test(units) &&
    units.replace('-', '').length <= MAX_DIGITS
  );
}
export function validateQuantity(quantity: Quantity) {
  if (
    !isObject(quantity) ||
    !isUnits(quantity.units) ||
    !isScale(quantity.scale, MAX_QUANTITY_SCALE)
  ) {
    throw new Error('invalid-financial-quantity');
  }
}
export function validatePrice(price: Price) {
  if (!isObject(price)) throw new Error('invalid-financial-price');
  validateCurrency({ code: price.code, scale: 0 });
  if (!isUnits(price.units) || !isScale(price.scale, MAX_PRICE_SCALE)) {
    throw new Error('invalid-financial-price');
  }
  // A price is never negative: a short is a side, not a sign (W5.1).
  if (price.units.startsWith('-')) throw new Error('invalid-financial-price');
}

// Parses a decimal string (what String() gives for a provider's double,
// exponent form included) exactly, at its smallest scale. Digits past
// `maxScale` that are not zeros (a double that is not the decimal it prints
// as) are refused rather than rounded.
function parseDecimal(decimal: string, maxScale: number) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(decimal);
  if (!match || decimal.length > MAX_DIGITS) {
    throw new Error('invalid-financial-decimal');
  }
  const fraction = match[3] ?? '';
  // The value is digits × 10^-scale.
  let digits = (match[2] + fraction).replace(/^0+(?=\d)/, '');
  let scale = fraction.length - Number(match[4] ?? 0);
  if (scale < 0) {
    digits += '0'.repeat(-scale);
    scale = 0;
  }
  while (scale > 0 && digits.endsWith('0')) {
    digits = digits.slice(0, -1);
    scale--;
  }
  if (/^0*$/.test(digits)) return { units: '0', scale: 0 };
  if (scale > maxScale) throw new Error('financial-precision-loss');
  if (digits.length > MAX_DIGITS) throw new Error('invalid-financial-decimal');
  return { units: match[1] + digits, scale };
}
// The same number at its smallest scale, so 1.0 and 1 compare equal.
function smallest<T extends { units: string; scale: number }>(value: T): T {
  let { units, scale } = value;
  // Every digit of a zero is a trailing one.
  if (units === '0') return { ...value, scale: 0 };
  while (scale > 0 && units.endsWith('0')) {
    units = units.slice(0, -1);
    scale--;
  }
  return { ...value, units, scale };
}
export function normalizeQuantity(quantity: Quantity): Quantity {
  validateQuantity(quantity);
  return smallest({ units: quantity.units, scale: quantity.scale });
}
export function normalizePrice(price: Price): Price {
  validatePrice(price);
  return smallest({ code: price.code, units: price.units, scale: price.scale });
}
export function decimalToQuantity(decimal: string): Quantity {
  return parseDecimal(decimal, MAX_QUANTITY_SCALE);
}
export function decimalToPrice(decimal: string, code: string): Price {
  validateCurrency({ code, scale: 0 });
  return { code, ...parseDecimal(decimal, MAX_PRICE_SCALE) };
}
