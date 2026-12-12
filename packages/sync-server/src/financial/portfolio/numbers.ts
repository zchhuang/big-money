import { validateCurrency } from '#financial/money';

import type { Price, Quantity } from './models';

const MAX_QUANTITY_SCALE = 9;
const MAX_PRICE_SCALE = 10;
const MAX_DIGITS = 40;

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
    units.length <= MAX_DIGITS
  );
}
export function validateQuantity(quantity: Quantity) {
  if (
    !isUnits(quantity.units) ||
    !isScale(quantity.scale, MAX_QUANTITY_SCALE)
  ) {
    throw new Error('invalid-financial-quantity');
  }
}
export function validatePrice(price: Price) {
  validateCurrency({ code: price.code, scale: 0 });
  if (!isUnits(price.units) || !isScale(price.scale, MAX_PRICE_SCALE)) {
    throw new Error('invalid-financial-price');
  }
}

// Parses a plain decimal string (what String() gives for a provider's double)
// at its smallest exact scale. Exponent notation, and digits past `maxScale`
// that are not zeros (a double that is not the decimal it prints as), are
// refused rather than rounded.
function parseDecimal(decimal: string, maxScale: number) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(decimal);
  if (!match || decimal.length > MAX_DIGITS) {
    throw new Error('invalid-financial-decimal');
  }
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > maxScale) {
    throw new Error('financial-precision-loss');
  }
  const magnitude = BigInt(match[2] + fraction);
  return {
    units: (match[1] && magnitude !== 0n ? -magnitude : magnitude).toString(),
    scale: magnitude === 0n ? 0 : fraction.length,
  };
}
export function decimalToQuantity(decimal: string): Quantity {
  return parseDecimal(decimal, MAX_QUANTITY_SCALE);
}
export function decimalToPrice(decimal: string, code: string): Price {
  validateCurrency({ code, scale: 0 });
  return { code, ...parseDecimal(decimal, MAX_PRICE_SCALE) };
}
