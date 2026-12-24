import type {
  AccountCollection,
  PortfolioAccountSummary,
  PortfolioStale,
  PortfolioTotals,
} from '@actual-app/core/types/models';

import type { FinancialAccount } from '#financial/models';

import type { HoldingSnapshot, Security } from './models';
import { reconcileValue } from './reconciliation';
import type { BrokerTotal } from './reconciliation';
import { previousTradingDay } from './trading-days';
import { valueSnapshot } from './valuation';
import type { SnapshotValuation, ValuedPosition } from './valuation';

// The portfolio read models (W5.1), built from what the store holds. Pure:
// the caller reads the rows and passes the time.

export type AccountInputs = {
  account: FinancialAccount;
  /**
   * Its positions with their cost from trades (`withDerivedBasis`), each at
   * the newest price known for it (`atNewestPrice`).
   */
  snapshot: (HoldingSnapshot & { positions: ValuedPosition[] }) | null;
  broker: BrokerTotal | undefined;
  collections: readonly AccountCollection[];
};

function staleness(
  snapshot: HoldingSnapshot,
  priceAsOf: string | null,
  collections: readonly AccountCollection[],
  currencyCode: string,
  now: Date,
  isEstimateOnly: boolean,
): PortfolioStale | null {
  const collection = collections.find(
    c =>
      c.provider === snapshot.source.provider &&
      c.connectionId === snapshot.source.connectionId,
  );
  const lastSeenAt = collection?.seenAt ?? null;
  if (collection?.missing) {
    return { reason: 'not-in-last-refresh', lastSeenAt };
  }
  const lastClose = previousTradingDay(
    now.toISOString().slice(0, 10),
    currencyCode,
  );
  // A private company's shares have no market close: their price is an
  // estimate with its own date, never an old close.
  if (isEstimateOnly) return null;
  const pricedOn = priceAsOf ?? snapshot.confirmedAt.slice(0, 10);
  return pricedOn < lastClose ? { reason: 'price-old', lastSeenAt } : null;
}

/** The subtype a source gives a private company's shares (equity by hand). */
export const PRIVATE_COMPANY_SUBTYPE = 'private company';

function isPrivateOnly(
  snapshot: HoldingSnapshot,
  securities: ReadonlyMap<string, Security>,
) {
  return (
    snapshot.positions.length > 0 &&
    snapshot.positions.every(
      position =>
        securities.get(position.securityId)?.subtype ===
        PRIVATE_COMPANY_SUBTYPE,
    )
  );
}

/** One account's summary, and its valuation when it has holdings. */
export function summarizeAccount(
  { account, snapshot, broker, collections }: AccountInputs,
  securities: ReadonlyMap<string, Security>,
  now: Date,
): { summary: PortfolioAccountSummary; valued: SnapshotValuation | null } {
  const base = {
    accountId: account.id,
    name: account.name,
    currency: account.currency,
    actualAccountId: account.actualAccountId,
  };
  if (!snapshot) {
    return {
      valued: null,
      summary: {
        ...base,
        state: 'no-holdings',
        source: null,
        observedAt: null,
        asOf: null,
        priceAsOf: null,
        total: null,
        cash: null,
        unrealizedGain: null,
        holdings: 0,
        unknownValues: 0,
        knownBasis: 0,
        unknownBasis: 0,
        derivedBasis: 0,
        partialBasis: 0,
        stale: null,
        reconciliation: { status: 'not-checked', reason: 'no-holdings' },
      },
    };
  }
  const valued = valueSnapshot(
    snapshot.positions,
    securities,
    account.currency,
  );
  return {
    valued,
    summary: {
      ...base,
      state: 'valued',
      source: snapshot.source,
      observedAt: snapshot.observedAt,
      asOf: snapshot.confirmedAt,
      priceAsOf: valued.priceAsOf,
      total: valued.total,
      cash: valued.cash,
      unrealizedGain: valued.unrealizedGain,
      holdings: snapshot.positions.length,
      unknownValues: valued.unknownValues,
      knownBasis: valued.knownBasis,
      unknownBasis: valued.unknownBasis,
      derivedBasis: valued.derivedBasis,
      partialBasis: valued.partialBasis,
      stale: staleness(
        snapshot,
        valued.priceAsOf,
        collections,
        account.currency.code,
        now,
        isPrivateOnly(snapshot, securities),
      ),
      reconciliation: reconcileValue(
        {
          total: valued.brokerTotal,
          holdings: snapshot.positions.length,
          unknownValues: valued.unknownValues,
          holdingBreaks: valued.holdingBreaks,
        },
        broker,
      ),
    },
  };
}

/** The valued accounts added up, one entry per currency, by code. */
export function portfolioTotals(
  accounts: readonly PortfolioAccountSummary[],
): PortfolioTotals[] {
  const byCurrency = new Map<
    string,
    {
      currency: PortfolioTotals['currency'];
      total: bigint;
      cash: bigint;
      gain: bigint;
      accounts: number;
      /** Accounts whose total is known, so the sum is not all unknown. */
      known: number;
      unknownValues: number;
      knownBasis: number;
      unknownBasis: number;
      derivedBasis: number;
      partialBasis: number;
      unreconciled: number;
      stale: number;
    }
  >();
  for (const account of accounts) {
    if (account.state !== 'valued') continue;
    const key = `${account.currency.code}:${account.currency.scale}`;
    const entry = byCurrency.get(key) ?? {
      currency: account.currency,
      total: 0n,
      cash: 0n,
      gain: 0n,
      accounts: 0,
      known: 0,
      unknownValues: 0,
      knownBasis: 0,
      unknownBasis: 0,
      derivedBasis: 0,
      partialBasis: 0,
      unreconciled: 0,
      stale: 0,
    };
    byCurrency.set(key, entry);
    // An account with no known value adds nothing; its `unknownValues`
    // mark the sum partial.
    if (account.total !== null) {
      entry.known++;
      entry.total += BigInt(account.total.minor);
      entry.cash += BigInt(account.cash?.minor ?? '0');
    }
    entry.gain += BigInt(account.unrealizedGain?.minor ?? '0');
    entry.accounts++;
    entry.unknownValues += account.unknownValues;
    entry.knownBasis += account.knownBasis;
    entry.unknownBasis += account.unknownBasis;
    entry.derivedBasis += account.derivedBasis;
    entry.partialBasis += account.partialBasis;
    if (account.reconciliation.status === 'unreconciled') entry.unreconciled++;
    if (account.stale) entry.stale++;
  }
  return [...byCurrency.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => {
      const at = (minor: bigint) => ({
        ...entry.currency,
        minor: minor.toString(),
      });
      return {
        currency: entry.currency,
        // No account with a known value: unknown, never zero.
        total: entry.known === 0 ? null : at(entry.total),
        cash: entry.known === 0 ? null : at(entry.cash),
        // As for an account: no known gain is unknown, not zero.
        unrealizedGain: entry.knownBasis === 0 ? null : at(entry.gain),
        accounts: entry.accounts,
        unknownValues: entry.unknownValues,
        knownBasis: entry.knownBasis,
        unknownBasis: entry.unknownBasis,
        derivedBasis: entry.derivedBasis,
        partialBasis: entry.partialBasis,
        unreconciled: entry.unreconciled,
        stale: entry.stale,
      };
    });
}
