import type { TransactionEntity } from '@actual-app/core/types/models';

// Property kept by hand: its value is the account's balance, moved by one
// adjustment each time the owner updates the estimate. What they paid is a
// synced preference beside the account's class.

/** What was paid for it, in cents, and when; the date is optional. */
export type Purchase = { price: number; date: string | null };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The preference's text, or null when it is missing or not a purchase. */
export function readPurchase(value: string | undefined): Purchase | null {
  if (!value) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const price: unknown = 'price' in parsed ? parsed.price : undefined;
  const date: unknown = 'date' in parsed ? parsed.date : null;
  if (typeof price !== 'number' || !Number.isInteger(price) || price < 0) {
    return null;
  }
  if (date !== null && (typeof date !== 'string' || !DAY.test(date))) {
    return null;
  }
  return { price, date: typeof date === 'string' ? date : null };
}

export function writePurchase(purchase: Purchase): string {
  return JSON.stringify(purchase);
}

/** The value less what was paid, and that as a share of what was paid. */
export function gainSince(purchase: Purchase, value: number) {
  const amount = value - purchase.price;
  return {
    amount,
    percent:
      purchase.price === 0
        ? null
        : Math.round((amount / purchase.price) * 1000) / 10,
  };
}

/**
 * The row that brings the account from what it held on `date` to `value`,
 * or null when it already holds that.
 */
export function valueAdjustment({
  accountId,
  date,
  value,
  balanceOn,
  notes,
}: {
  accountId: TransactionEntity['account'];
  date: string;
  value: number;
  balanceOn: number;
  notes: string;
}): Pick<
  TransactionEntity,
  'account' | 'date' | 'amount' | 'cleared' | 'notes'
> | null {
  const amount = value - balanceOn;
  if (amount === 0) return null;
  return { account: accountId, date, amount, cleared: true, notes };
}
