import type {
  AccountBase,
  Holding,
  HoldingTaxLot,
  InvestmentTransaction,
  Security,
  Transaction,
} from 'plaid/legacy';

import { counterpartyOf } from '#financial/counterparty';
import type {
  AccountBalance,
  AccountDefinition,
  Counterparty,
  Currency,
  Json,
  Money,
  SourceTransaction,
} from '#financial/models';
import { decimalToMoney } from '#financial/money';
import { ACTIVITY_TYPES } from '#financial/portfolio/models';
import type {
  ActivityType,
  SourceActivity,
  SourcePosition,
  SourceSecurity,
  TaxLot,
} from '#financial/portfolio/models';
import {
  decimalToPrice,
  decimalToQuantity,
} from '#financial/portfolio/numbers';
import { roundHalfAwayFromZero } from '#financial/portfolio/valuation';

// Currency precision is explicit: the provider's currency symbol/code alone is
// insufficient to infer safe units (including unofficial currencies).
export type PlaidAccountInput = Pick<AccountBase, 'name' | 'type'> & {
  balances: Pick<
    AccountBase['balances'],
    'iso_currency_code' | 'unofficial_currency_code'
  >;
};
export function plaidAccount(
  account: PlaidAccountInput,
  currency: Currency,
): AccountDefinition {
  if (
    (account.balances.iso_currency_code ??
      account.balances.unofficial_currency_code) !== currency.code
  ) {
    throw new Error('financial-account-currency-mismatch');
  }
  const type =
    account.type === 'depository'
      ? 'bank'
      : account.type === 'credit'
        ? 'credit_card'
        : account.type === 'loan'
          ? 'loan'
          : account.type === 'investment'
            ? 'investment'
            : 'other';
  return { name: account.name, type, currency };
}
export type PlaidBalanceInput = Pick<AccountBase, 'type'> & {
  balances: Pick<AccountBase['balances'], 'current' | 'last_updated_datetime'>;
};
// The account's current balance in the financial model's sign: Plaid reports
// what a credit or loan account owes as positive, which is a debt here.
// `storedAt` dates it when Plaid gives no update time. Null when Plaid
// reports no balance. An investment account's value (Plaid's `investment`, or
// its older `brokerage` type) belongs to the portfolio model, so none is read
// for it (undefined: not reported).
export function plaidBalance(
  account: PlaidBalanceInput,
  currency: Currency,
  storedAt: string,
): AccountBalance | null | undefined {
  if (account.type === 'investment' || account.type === 'brokerage') {
    return undefined;
  }
  const { current, last_updated_datetime } = account.balances;
  if (current === null || current === undefined) return null;
  const amount = decimalToMoney(String(current), currency);
  if (account.type === 'credit' || account.type === 'loan') {
    amount.minor = (-BigInt(amount.minor)).toString();
  }
  return { current: amount, asOf: last_updated_datetime ?? storedAt };
}
export type PlaidTransactionInput = Pick<
  Transaction,
  | 'transaction_id'
  | 'account_id'
  | 'date'
  | 'datetime'
  | 'amount'
  | 'name'
  | 'merchant_name'
  | 'merchant_entity_id'
  | 'iso_currency_code'
  | 'unofficial_currency_code'
  | 'pending'
  | 'pending_transaction_id'
  | 'personal_finance_category'
>;
// Plaid's own categories for money moving between accounts.
const TRANSFER_PRIMARY = new Set(['TRANSFER_IN', 'TRANSFER_OUT']);
const TRANSFER_DETAILED = new Set(['LOAN_PAYMENTS_CREDIT_CARD_PAYMENT']);
function isTransferCategory(
  category: PlaidTransactionInput['personal_finance_category'],
) {
  return (
    !!category &&
    (TRANSFER_PRIMARY.has(category.primary) ||
      TRANSFER_DETAILED.has(category.detailed))
  );
}
// The merchant Plaid recognized. Plaid names people only in free text, so a
// row without a merchant has no counterparty, and money moving between the
// user's own accounts has none either (the merchant there is the bank).
function merchantOf(
  transaction: PlaidTransactionInput,
): Counterparty | undefined {
  if (
    transaction.personal_finance_category &&
    isTransferCategory(transaction.personal_finance_category)
  ) {
    return undefined;
  }
  return counterpartyOf(
    transaction.merchant_name,
    'merchant',
    transaction.merchant_entity_id,
  );
}
// Plaid has no refund category; its raw name sometimes says so. Only these
// whole words count ("Returnable" does not). Not "credit": interest and
// cashback credits are no refunds.
const REFUND_WORD = /\b(refund|return)\b/i;
// Normalizes one Plaid transaction before its account and batch are known.
export function plaidSourceTransaction(
  transaction: PlaidTransactionInput,
  currency: Currency,
): SourceTransaction {
  const code =
    transaction.iso_currency_code ?? transaction.unofficial_currency_code;
  if (code !== currency.code) {
    throw new Error('financial-account-currency-mismatch');
  }
  // Plaid reports expenses as positive; canonical/Actual cash flows are negative.
  const amount = decimalToMoney(String(transaction.amount), currency);
  amount.minor = (-BigInt(amount.minor)).toString();
  const raw: Json = JSON.parse(JSON.stringify(transaction));
  const counterparty = merchantOf(transaction);
  return {
    externalId: transaction.transaction_id,
    sourceAccountId: transaction.account_id,
    date: transaction.date,
    ...(transaction.datetime ? { bookedAt: transaction.datetime } : {}),
    amount,
    description: transaction.merchant_name ?? transaction.name,
    status: transaction.pending ? 'pending' : 'posted',
    verification: 'verified',
    ...(transaction.personal_finance_category
      ? {
          transferHint: isTransferCategory(
            transaction.personal_finance_category,
          ),
        }
      : {}),
    ...(counterparty ? { counterparty } : {}),
    ...(REFUND_WORD.test(transaction.name) ? { refundHint: true } : {}),
    ...(transaction.pending_transaction_id
      ? { replacesExternalId: transaction.pending_transaction_id }
      : {}),
    raw,
  };
}

// Investment data. Plaid's numbers are doubles; each one is read through
// String(), its shortest round-trip form, into the exact parsers. No
// arithmetic touches a float: signs flip on the integer string.
function printed(value: number) {
  if (!Number.isFinite(value)) throw new Error('invalid-financial-decimal');
  return String(value);
}
function negated(minor: string) {
  return minor === '0'
    ? minor
    : minor.startsWith('-')
      ? minor.slice(1)
      : `-${minor}`;
}
const MAX_MONEY_SCALE = 12;
const MAX_EXTRA_MONEY_SCALE = 4;
const MAX_SIGNIFICANT_DIGITS = 15;
// Portfolio money (values, cost basis, activity amounts) keeps the digits the
// provider sent: the currency's scale, or finer when the value has sub-cent
// digits (1265.625 USD), never rounded. The currency must be one the adapter
// knows the scale of.
export function exactMoney(
  value: number,
  code: string,
  currencies: Readonly<Record<string, number>>,
): Money {
  const minimum = currencies[code];
  if (minimum === undefined) throw new Error('unsupported-currency');
  const exact = decimalToQuantity(printed(value));
  const scale = Math.max(minimum, exact.scale);
  // A double prints up to 17 significant digits, and float noise lives in the
  // last ones: 3 * 123456.1 prints as 370368.30000000005. A real amount has at
  // most 15 significant digits and a few digits past its currency's scale.
  const significant = exact.units.replace(/^-?0*/, '').length;
  if (
    significant > MAX_SIGNIFICANT_DIGITS ||
    scale > Math.min(minimum + MAX_EXTRA_MONEY_SCALE, MAX_MONEY_SCALE)
  ) {
    throw new Error('financial-precision-loss');
  }
  const minor =
    exact.units === '0' ? '0' : exact.units + '0'.repeat(scale - exact.scale);
  return { code, scale, minor };
}
// `value` rounded to the currency's minor unit, half away from zero, from the
// decimal Plaid printed. Past fifteen digits before the point a double has
// lost whole units, so that one is refused (`financial-precision-loss`).
function minorUnitMoney(
  value: number,
  code: string,
  currencies: Readonly<Record<string, number>>,
): Money {
  const scale = currencies[code];
  if (scale === undefined) throw new Error('unsupported-currency');
  // Under a millionth, the digits may be too many to read.
  const exact =
    Math.abs(value) < 1e-6
      ? { units: '0', scale: 0 }
      : decimalToQuantity(printed(value));
  const minor = roundHalfAwayFromZero(
    BigInt(exact.units),
    exact.scale,
    scale,
  ).toString();
  if (minor.replace('-', '').length > MAX_SIGNIFICANT_DIGITS) {
    throw new Error('financial-precision-loss');
  }
  return { code, scale, minor };
}
// An activity record's amount or fees. One with more digits than money carries
// (12.3456789, or float noise) is rounded to the currency's minor unit, half
// away from zero: refusing it would lose the whole record for a fraction of a
// cent.
export function activityMoney(
  value: number,
  code: string,
  currencies: Readonly<Record<string, number>>,
): Money {
  try {
    return exactMoney(value, code, currencies);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== 'financial-precision-loss'
    ) {
      throw error;
    }
    return minorUnitMoney(value, code, currencies);
  }
}
// A value Plaid computed (a holding's value, its cost basis, a lot's cost
// basis) is a double such as 4417.3245 or 1234.5600000000002. It is rounded
// to the currency's minor unit, half away from zero, as every reader works in
// that unit: kept at a finer scale, no total, gain or average could use it.
// It is optional in the portfolio, so one that cannot be read (seventeen
// digits before the point) is left out rather than costing the account its
// snapshot.
function computedMoney(
  value: number | null | undefined,
  code: string,
  currencies: Readonly<Record<string, number>>,
): Money | null {
  if (value === null || value === undefined) return null;
  try {
    return minorUnitMoney(value, code, currencies);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'financial-precision-loss' ||
        error.message === 'invalid-financial-decimal')
    ) {
      return null;
    }
    throw error;
  }
}
function currencyOf(record: {
  iso_currency_code: string | null;
  unofficial_currency_code: string | null;
}) {
  return record.iso_currency_code ?? record.unofficial_currency_code;
}

export type PlaidSecurityInput = Pick<
  Security,
  | 'security_id'
  | 'name'
  | 'ticker_symbol'
  | 'figi'
  | 'type'
  | 'subtype'
  | 'is_cash_equivalent'
  | 'close_price'
  | 'close_price_as_of'
  | 'iso_currency_code'
  | 'unofficial_currency_code'
>;
// CUSIP, ISIN and SEDOL are licensed and left out.
// The close price is optional: one it cannot read exactly is left out, so the
// security and every holding in it are kept.
function securityClosePrice(security: PlaidSecurityInput, code: string | null) {
  if (security.close_price === null || code === null) return null;
  // A price is never negative; one that is says nothing (W5.1).
  if (security.close_price < 0) return null;
  try {
    return decimalToPrice(printed(security.close_price), code);
  } catch {
    return null;
  }
}
export function plaidSecurity(security: PlaidSecurityInput): SourceSecurity {
  const code = currencyOf(security);
  const closePrice = securityClosePrice(security, code);
  return {
    externalId: security.security_id,
    name: security.name,
    ticker: security.ticker_symbol,
    figi: security.figi,
    type: security.type || 'other',
    subtype: security.subtype ?? null,
    isCashEquivalent: security.is_cash_equivalent ?? false,
    closePrice,
    closePriceAsOf: closePrice ? security.close_price_as_of : null,
  };
}

export type PlaidPositionInput = Pick<
  Holding,
  | 'account_id'
  | 'security_id'
  | 'quantity'
  | 'institution_price'
  | 'institution_price_as_of'
  | 'institution_value'
  | 'cost_basis'
  | 'iso_currency_code'
  | 'unofficial_currency_code'
> & {
  // Stored JSON can carry null where the SDK types an omitted field.
  tax_lots?: HoldingTaxLot[] | null;
};
function magnitude(value: number) {
  const quantity = decimalToQuantity(printed(value));
  return { ...quantity, units: quantity.units.replace('-', '') };
}
function taxLots(
  lots: HoldingTaxLot[],
  code: string,
  currencies: Readonly<Record<string, number>>,
): TaxLot[] {
  // A lot without a quantity says too little to keep; dropping every lot
  // keeps the position, where a rejection would drop the account's snapshot.
  if (lots.some(lot => lot?.quantity === null || lot?.quantity === undefined)) {
    return [];
  }
  return lots.map(lot => ({
    quantity: magnitude(lot.quantity ?? 0),
    costBasis: computedMoney(lot.cost_basis, code, currencies),
    purchasedOn: lot.original_purchase_datetime?.slice(0, 10) ?? null,
  }));
}
// A negative quantity, or lots that are all short, is a short position.
export function isShortHolding(
  holding: Pick<PlaidPositionInput, 'quantity' | 'tax_lots'>,
) {
  const lots = holding.tax_lots ?? [];
  return (
    printed(holding.quantity).startsWith('-') ||
    (lots.length > 0 && lots.every(lot => lot?.position_type === 'SHORT'))
  );
}
// Its quantity is a magnitude; the side carries the direction.
export function plaidPosition(
  holding: PlaidPositionInput,
  currencies: Readonly<Record<string, number>>,
): SourcePosition {
  const code = currencyOf(holding);
  if (code === null) throw new Error('unsupported-currency');
  const lots = holding.tax_lots ?? [];
  return {
    securityExternalId: holding.security_id,
    side: isShortHolding(holding) ? 'short' : 'long',
    quantity: magnitude(holding.quantity),
    // A negative price is left out, so the broker's value counts instead.
    ...(holding.institution_price < 0
      ? { price: null, priceAsOf: null }
      : {
          price: decimalToPrice(printed(holding.institution_price), code),
          priceAsOf: holding.institution_price_as_of ?? null,
        }),
    value: computedMoney(holding.institution_value, code, currencies),
    costBasis: computedMoney(holding.cost_basis, code, currencies),
    taxLots: taxLots(lots, code, currencies),
  };
}

export type PlaidActivityInput = Pick<
  InvestmentTransaction,
  | 'investment_transaction_id'
  | 'account_id'
  | 'security_id'
  | 'date'
  | 'name'
  | 'quantity'
  | 'amount'
  | 'price'
  | 'fees'
  | 'type'
  | 'subtype'
  | 'iso_currency_code'
  | 'unofficial_currency_code'
>;
function activityType(type: string): ActivityType {
  return ACTIVITY_TYPES.find(known => known === type) ?? 'other';
}
// Plaid's amount is positive when cash leaves the account; the portfolio's
// is positive when it comes in. Fees stay a positive cost.
export function plaidActivity(
  activity: PlaidActivityInput,
  currencies: Readonly<Record<string, number>>,
): SourceActivity {
  const code = currencyOf(activity);
  if (code === null) throw new Error('unsupported-currency');
  const amount = activityMoney(activity.amount, code, currencies);
  return {
    externalId: activity.investment_transaction_id,
    sourceAccountId: activity.account_id,
    securityExternalId: activity.security_id,
    date: activity.date,
    type: activityType(activity.type),
    subtype: activity.subtype,
    quantity: decimalToQuantity(printed(activity.quantity)),
    price:
      activity.price < 0 ? null : decimalToPrice(printed(activity.price), code),
    amount: { ...amount, minor: negated(amount.minor) },
    fees:
      activity.fees === null
        ? null
        : activityMoney(activity.fees, code, currencies),
    description: activity.name,
  };
}
