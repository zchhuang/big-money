import type { Price } from '#financial/portfolio/models';
import { decimalToPrice } from '#financial/portfolio/numbers';

/**
 * A provider's price, read exactly: a JSON number at the decimal it prints as
 * (`String()`, the shortest that reads back the same), or a decimal string.
 * Null for a missing, negative or unreadable one.
 */
export function readPrice(value: unknown, currency = 'USD'): Price | null {
  let decimal: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    decimal = String(value);
  } else if (typeof value === 'string' && value.trim() !== '') {
    decimal = value.trim();
  } else {
    return null;
  }
  try {
    const price = decimalToPrice(decimal, currency);
    return price.units.startsWith('-') ? null : price;
  } catch {
    return null;
  }
}

/** A share count, or null when it is not a whole, safe number. */
export function readVolume(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' &&
    Number.isSafeInteger(number) &&
    number >= 0
    ? number
    : null;
}

/** `2024-01-02T00:00:00.000Z` or `2024-01-02` → `2024-01-02`. */
export function readDay(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
    ? day
    : null;
}
