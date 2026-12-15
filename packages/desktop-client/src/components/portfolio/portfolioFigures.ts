import type {
  PortfolioAccountSummary,
  PortfolioMoney,
  PortfolioPrice,
  PortfolioQuantity,
  PortfolioTotals,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import type { StatusTone } from '#components/banksync/connectionStatus';
import { withMinus } from '#components/wealth/wealthLabels';
import type { FormatType } from '#hooks/useFormat';

import type { HoldingKind } from './holdingRows';

/** The budget's own amount formatting (`useFormat`). */
export type AmountFormat = {
  (value: unknown, type?: FormatType): string;
  currency: { code: string; decimalPlaces: number };
};

/**
 * An exact amount as the screens show it. In the budget's currency, at its
 * decimals, the budget's own format, so it reads like every other figure;
 * a budget with no currency set shows `bareCode` that way instead. Otherwise
 * its exact digits and its code: never a float, never another currency's
 * symbol, never two currencies that look alike.
 */
export function formatMoney(
  money: PortfolioMoney,
  format: AmountFormat,
  {
    signed = false,
    whole = false,
    bareCode = null,
  }: {
    signed?: boolean;
    /** Without the decimals, as on an axis. */
    whole?: boolean;
    bareCode?: string | null;
  } = {},
): string {
  const { code, decimalPlaces } = format.currency;
  const minor = BigInt(money.minor);
  if (
    (code === '' ? bareCode === money.code : code === money.code) &&
    money.scale === (code === '' ? 2 : decimalPlaces) &&
    // Exact as a number: about 90 trillion in a two-decimal currency.
    minor <= BigInt(Number.MAX_SAFE_INTEGER) &&
    -minor <= BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    return withMinus(
      format(
        Number(minor),
        whole
          ? 'financial-no-decimals'
          : // Nothing gained is not a gain.
            signed && minor !== 0n
            ? 'financial-with-sign'
            : 'financial',
      ),
    );
  }
  const negative = minor < 0n;
  const digits = (negative ? -minor : minor)
    .toString()
    .padStart(money.scale + 1, '0');
  const integer = digits.slice(0, digits.length - money.scale);
  const fraction =
    money.scale > 0 && !whole ? `.${digits.slice(-money.scale)}` : '';
  const sign = negative ? '−' : signed && minor > 0n ? '+' : '';
  return `${sign}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction} ${money.code}`;
}

/**
 * An account's status at the right of its row, in Source Health's words
 * and tones (`connectionStatus`): what needs the person first. `money` is null
 * in privacy mode, which names no amount.
 */
export function accountStatus(
  t: TFunction,
  account: PortfolioAccountSummary,
  money: ((value: PortfolioMoney) => string) | null,
): { label: string; tone: StatusTone } {
  if (account.state === 'no-holdings') {
    return { label: t('no holdings yet'), tone: 'quiet' };
  }
  if (account.reconciliation.status === 'unreconciled') {
    const { difference } = account.reconciliation;
    const minor = BigInt(difference.minor);
    // The total agrees and a holding in it does not.
    if (minor === 0n || money === null) {
      return { label: `! ${t('differs from broker')}`, tone: 'attention' };
    }
    const amount = money({
      ...difference,
      minor: (minor < 0n ? -minor : minor).toString(),
    });
    return {
      label: `! ${
        minor < 0n
          ? t('{{amount}} short of the broker', { amount })
          : t('{{amount}} over the broker', { amount })
      }`,
      tone: 'attention',
    };
  }
  if (account.stale) {
    return {
      label:
        account.stale.reason === 'price-old'
          ? `! ${t('prices out of date')}`
          : `! ${t('not in last refresh')}`,
      tone: 'attention',
    };
  }
  if (account.total === null) {
    return {
      label: t('unknown · {{count}} unpriced', {
        count: account.unknownValues,
      }),
      tone: 'quiet',
    };
  }
  if (account.unknownValues > 0) {
    return {
      label: t('partial · {{count}} unpriced', {
        count: account.unknownValues,
      }),
      tone: 'quiet',
    };
  }
  if (account.reconciliation.status === 'reconciled') {
    return { label: t('ok · matches broker'), tone: 'ok' };
  }
  return { label: t('not checked'), tone: 'quiet' };
}

/** Why an account's value was not checked against the broker. */
export function notCheckedReason(
  t: TFunction,
  account: PortfolioAccountSummary,
): string | null {
  const check = account.reconciliation;
  if (check.status !== 'not-checked') return null;
  switch (check.reason) {
    case 'no-broker-total':
      return t('The broker sent no account total to check against.');
    case 'currency-mismatch':
      return t("The broker's total is in another currency.");
    case 'values-unknown':
      return account.total === null
        ? t('No holding has a price, so the value is unknown.')
        : t('Some holdings have no price, so the total is partial.');
    case 'no-holdings':
      return null;
    case 'broker-total-stale':
      return t(
        "The broker's total was not read with these holdings, so it is not compared.",
      );
    default:
      return null;
  }
}

/**
 * The line under the Stat Strip that names what needs the person, or null
 * when nothing does.
 */
export function attentionLine(
  t: TFunction,
  totals: PortfolioTotals,
): string | null {
  const parts: string[] = [];
  if (totals.unreconciled > 0) {
    parts.push(
      t('{{count}} accounts differ from the broker', {
        count: totals.unreconciled,
        defaultValue_one: '{{count}} account differs from the broker',
      }),
    );
  }
  if (totals.stale > 0) {
    parts.push(
      t('{{count}} accounts are out of date', {
        count: totals.stale,
        defaultValue_one: '{{count}} account is out of date',
      }),
    );
  }
  return parts.length > 0 ? `! ${parts.join(' · ')}` : null;
}

/** A decimal's digits as they are, grouped: no float, no rounding. */
function digitsOf(
  { units, scale }: { units: string; scale: number },
  minimum = 0,
): string {
  const isNegative = units.startsWith('-');
  const digits = units.replace('-', '').padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  const fraction = (scale > 0 ? digits.slice(-scale) : '')
    .replace(/0+$/, '')
    .padEnd(minimum, '0');
  return `${isNegative ? '−' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction && `.${fraction}`}`;
}

export function formatQuantity(quantity: PortfolioQuantity): string {
  return digitsOf(quantity);
}

/**
 * Every digit the broker sent, and at least cents. A price in another currency
 * than `mainCode`, the one the figures around it are in, says which.
 */
export function formatPrice(price: PortfolioPrice, mainCode: string): string {
  const digits = digitsOf(price, 2);
  return price.code === mainCode ? digits : `${digits} ${price.code}`;
}

export function formatPercent(
  percent: number,
  { digits = 1, signed = false }: { digits?: number; signed?: boolean } = {},
): string {
  const figure = Math.abs(percent).toFixed(digits);
  // Rounded to nothing, it has no sign.
  const isZero = Number(figure) === 0;
  const sign = isZero ? '' : percent < 0 ? '−' : signed ? '+' : '';
  return `${sign}${figure}%`;
}

export function kindLabel(t: TFunction, kind: HoldingKind): string {
  switch (kind) {
    case 'etf':
      return t('ETFs');
    case 'fund':
      return t('Mutual funds');
    case 'stock':
      return t('Stocks');
    case 'bond':
      return t('Bonds');
    case 'option':
      return t('Options');
    case 'crypto':
      return t('Crypto');
    case 'cash':
      return t('Cash');
    default:
      return t('Other');
  }
}

function minorOf({ total }: PortfolioAccountSummary) {
  return total && BigInt(total.minor);
}

/** Orders accounts the largest first, the unknown last, then by name. */
export function bySize(
  a: PortfolioAccountSummary,
  b: PortfolioAccountSummary,
): number {
  const left = minorOf(a);
  const right = minorOf(b);
  if (left !== right) {
    if (left === null) return 1;
    if (right === null) return -1;
    return left > right ? -1 : 1;
  }
  return a.name.localeCompare(b.name) || a.accountId.localeCompare(b.accountId);
}

/**
 * Whether a currency's total leaves something out: a holding with no value,
 * or an account not read yet. A share of it is then of what has a value.
 */
export function isTotalPartial(
  {
    accounts,
    totals,
  }: {
    accounts: readonly PortfolioAccountSummary[];
    totals: readonly PortfolioTotals[];
  },
  { code, scale }: { code: string; scale: number },
): boolean {
  const isOurs = ({
    currency,
  }: {
    currency: { code: string; scale: number };
  }) => currency.code === code && currency.scale === scale;
  return (
    totals.some(entry => isOurs(entry) && entry.unknownValues > 0) ||
    accounts.some(entry => isOurs(entry) && entry.state === 'no-holdings')
  );
}
