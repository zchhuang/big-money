// Equity entered by hand as a source for the financial module: one company's
// grants become one investment account's holdings in a SourceBatch, valued at
// the owner's estimate. Normalizes only; it never writes the ledger
// (sync-server AGENTS.md). Pure: the day and time are given.

import type {
  EquityCompanyInput,
  EquityGrantInput,
} from '@actual-app/core/types/models';

import type { Money, SourceBatch } from '#financial/models';
import type { Price, SourcePosition } from '#financial/portfolio/models';
import { decimalToPrice } from '#financial/portfolio/numbers';
import { PRIVATE_COMPANY_SUBTYPE } from '#financial/portfolio/overview';
import { holdingValue } from '#financial/portfolio/valuation';

import { vestedOn } from './vesting';

export const EQUITY_PROVIDER = 'manual-equity';
/** The one account of a company's connection. */
export const EQUITY_ACCOUNT = 'equity';
const USD = { code: 'USD', scale: 2 };
// A day's number since 1970-01-01, which a revision is multiplied past.
const DAYS = 1_000_000;

/** A decimal price the owner entered, or null. */
export function priceOf(decimal: string | null): Price | null {
  return decimal === null ? null : decimalToPrice(decimal, 'USD');
}

/** `price` less `strike` (when there is one), never below 0. */
export function spreadOf(price: Price, strike: Price | null): Price {
  if (strike === null) return price;
  const scale = Math.max(price.scale, strike.scale);
  const at = (p: Price) => BigInt(p.units) * 10n ** BigInt(scale - p.scale);
  const spread = at(price) - at(strike);
  return {
    code: price.code,
    scale,
    units: (spread > 0n ? spread : 0n).toString(),
  };
}

/** Whole shares at a per-share price, in cents. */
export function valueOf(shares: number, price: Price): Money {
  const value = holdingValue(
    { units: String(shares), scale: 0 },
    price,
    'long',
    USD,
  );
  // Prices are entered in dollars, the account's currency.
  if (value === null) throw new Error('equity-currency-mismatch');
  return value;
}

/** What one share of the grant is worth at the estimate; null without one. */
export function grantSharePrice(
  company: EquityCompanyInput,
  grant: EquityGrantInput,
): Price | null {
  const price = priceOf(company.price);
  if (price === null) return null;
  return spreadOf(
    price,
    grant.kind === 'option' ? priceOf(grant.strike) : null,
  );
}

function epochDay(day: string) {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

/**
 * The batch version: a new revision or a new day is a new batch, and the same
 * day read again is the same one. A closed company's last batch does not
 * change with the day.
 */
export function equityVersion(
  revision: number,
  day: string,
  isClosed: boolean,
) {
  return revision * DAYS + (isClosed ? 0 : epochDay(day));
}

const KIND_NAMES = {
  option: 'options',
  rsu: 'RSUs',
  shares: 'shares',
} as const;

/** The security a grant is shown as on Portfolio. */
export function grantSecurityName(
  company: EquityCompanyInput,
  grant: EquityGrantInput,
) {
  const label = grant.label.trim() || grant.grantedOn;
  return `${company.name} ${KIND_NAMES[grant.kind]} · ${label}`;
}

export type EquitySourceInput = {
  companyId: string;
  revision: number;
  isClosed: boolean;
  company: EquityCompanyInput;
  grants: ReadonlyArray<{ id: string; input: EquityGrantInput }>;
};

/**
 * One company as one read: its account, a security for each grant, and the
 * vested shares of each as of `day`. A grant with nothing vested is not
 * held. Without an estimate every holding's value is unknown, never 0, and
 * there is no total; a closed company holds nothing.
 */
export function equityBatch(
  { companyId, revision, isClosed, company, grants }: EquitySourceInput,
  day: string,
  observedAt: string,
): SourceBatch {
  const held = isClosed ? [] : grants;
  const securities = held.map(({ id, input }) => {
    const price = grantSharePrice(company, input);
    return {
      externalId: id,
      name: grantSecurityName(company, input),
      ticker: null,
      figi: null,
      type: input.kind === 'option' ? 'derivative' : 'equity',
      // No market close: Portfolio shows the estimate's own date.
      subtype: PRIVATE_COMPANY_SUBTYPE,
      isCashEquivalent: false,
      closePrice: price,
      closePriceAsOf: price === null ? null : company.priceAsOf,
    };
  });
  const positions: SourcePosition[] = [];
  let total = 0n;
  for (const { id, input } of held) {
    const vested = vestedOn(input, day);
    if (vested === 0) continue;
    const price = grantSharePrice(company, input);
    const value = price === null ? null : valueOf(vested, price);
    if (value) total += BigInt(value.minor);
    positions.push({
      securityExternalId: id,
      side: 'long',
      quantity: { units: String(vested), scale: 0 },
      price,
      priceAsOf: price === null ? null : company.priceAsOf,
      value,
      // What was paid (or would be, to exercise) is not entered.
      costBasis: null,
      taxLots: [],
    });
  }
  const hasValue = isClosed || company.price !== null;
  return {
    source: { provider: EQUITY_PROVIDER, connectionId: companyId },
    version: equityVersion(revision, day, isClosed),
    observedAt,
    accounts: [
      {
        externalId: EQUITY_ACCOUNT,
        definition: { name: company.name, type: 'investment', currency: USD },
        balance: hasValue
          ? {
              current: { ...USD, minor: total.toString() },
              asOf: observedAt,
            }
          : null,
      },
    ],
    transactions: [],
    coverage: { kind: 'full' },
    rejected: [],
    securities,
    holdings: [{ sourceAccountId: EQUITY_ACCOUNT, positions }],
  };
}
