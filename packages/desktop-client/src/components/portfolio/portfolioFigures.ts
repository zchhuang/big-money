import type {
  PortfolioAccountSummary,
  PortfolioMoney,
  PortfolioTotals,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import type { StatusTone } from '#components/banksync/connectionStatus';
import type { FormatType } from '#hooks/useFormat';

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
    bareCode = null,
  }: { signed?: boolean; bareCode?: string | null } = {},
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
    return format(Number(minor), signed ? 'financial-with-sign' : 'financial');
  }
  const negative = minor < 0n;
  const digits = (negative ? -minor : minor)
    .toString()
    .padStart(money.scale + 1, '0');
  const whole = digits.slice(0, digits.length - money.scale);
  const fraction = money.scale > 0 ? `.${digits.slice(-money.scale)}` : '';
  const sign = negative ? '−' : signed && minor > 0n ? '+' : '';
  return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction} ${money.code}`;
}

/**
 * An account's status at the right of its row, in Source Health's words
 * and tones (`connectionStatus`): what needs the person first.
 */
export function accountStatus(
  t: TFunction,
  account: PortfolioAccountSummary,
): { label: string; tone: StatusTone } {
  if (account.state === 'no-holdings') {
    return { label: t('no holdings yet'), tone: 'quiet' };
  }
  if (account.reconciliation.status === 'unreconciled') {
    return { label: `! ${t('differs from broker')}`, tone: 'attention' };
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

/**
 * The currency a budget with no currency set shows as bare numbers: the
 * portfolio's only one. With several, each figure carries its code.
 */
export function bareCurrency(totals: PortfolioTotals[]): string | null {
  return totals.length === 1 ? totals[0].currency.code : null;
}

/** The context under the value cell: whether the total is whole. */
export function valueContext(t: TFunction, totals: PortfolioTotals): string {
  if (totals.total === null) {
    return t('no holding has a price');
  }
  if (totals.unknownValues > 0) {
    return t('partial · {{count}} holdings unpriced', {
      count: totals.unknownValues,
      defaultValue_one: 'partial · {{count}} holding unpriced',
    });
  }
  return t('{{count}} accounts', {
    count: totals.accounts,
    defaultValue_one: '{{count}} account',
  });
}

/** The context under the gain cell: how much of it is known. */
export function gainContext(t: TFunction, totals: PortfolioTotals): string {
  if (totals.unrealizedGain === null) {
    return t('no cost basis reported');
  }
  if (totals.unknownBasis > 0) {
    return t('partial · basis unknown for {{count}} holdings', {
      count: totals.unknownBasis,
      defaultValue_one: 'partial · basis unknown for {{count}} holding',
    });
  }
  return t('unrealized, all holdings');
}
