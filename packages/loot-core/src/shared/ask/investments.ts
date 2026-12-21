import { isNotServed } from '#shared/wealth/wealthSources';
import type { PortfolioHoldings, PortfolioMoney } from '#types/models';

import type { AskBudget } from './budget';
import { askError } from './models';
import type { Answered, Money } from './models';

const MAX_HOLDINGS = 30;

/** Exact until here: the sums are done on the integers. */
function toNumber(amount: PortfolioMoney | null): Money {
  return amount === null ? null : Number(amount.minor) / 10 ** amount.scale;
}

function addKnown(values: ReadonlyArray<PortfolioMoney | null>) {
  const known = values.filter(value => value !== null);
  return {
    amount:
      known.length === 0
        ? null
        : toNumber({
            ...known[0],
            minor: String(
              known.reduce((sum, { minor }) => sum + BigInt(minor), 0n),
            ),
          }),
    ...(values.length > known.length
      ? { unknown: values.length - known.length }
      : {}),
  };
}

async function holdingsOf(budget: AskBudget, portfolio: PortfolioHoldings) {
  const groups = new Map<string, PortfolioHoldings['positions']>();
  for (const position of portfolio.positions) {
    // One security at two brokers is one holding, in one currency.
    const key = `${position.holdingId}|${position.side}|${position.value?.code}|${position.value?.scale}`;
    groups.set(key, [...(groups.get(key) ?? []), position]);
  }
  return Promise.all(
    [...groups.values()].slice(0, MAX_HOLDINGS).map(async positions => ({
      name: await budget.text(positions[0].name),
      ticker: await budget.text(positions[0].ticker),
      ...(positions[0].isCash ? { isCash: true } : {}),
      currency: positions[0].value?.code ?? null,
      value: addKnown(positions.map(({ value }) => value)),
      ...(positions[0].isCash
        ? {}
        : { gain: addKnown(positions.map(entry => entry.unrealizedGain)) }),
    })),
  );
}

/** What the investment accounts are worth, and gained since bought. */
export async function investments(
  budget: AskBudget,
  { holdings = false }: { holdings?: boolean } = {},
): Promise<Answered> {
  const result = await budget.send('portfolio-holdings-get');
  if ('error' in result) {
    if (isNotServed(result.error)) {
      return {
        period: null,
        leftOut: [
          'No investment account is connected. One kept by hand counts in net worth only.',
        ],
        data: { accounts: [] },
      };
    }
    throw askError('The server could not give the investments.');
  }
  const portfolio = result.data;
  const labels = await budget.labels();
  const unpriced = portfolio.accounts.reduce(
    (sum, { unknownValues }) => sum + unknownValues,
    0,
  );
  const noCost = portfolio.accounts.reduce(
    (sum, { unknownBasis }) => sum + unknownBasis,
    0,
  );
  const derived = portfolio.accounts.reduce(
    (sum, { derivedBasis }) => sum + derivedBasis,
    0,
  );
  const stale = portfolio.accounts.filter(entry => entry.stale !== null);
  const off = portfolio.accounts.filter(
    ({ reconciliation }) => reconciliation.status === 'unreconciled',
  );
  const positions = new Set(portfolio.positions.map(entry => entry.holdingId));
  return {
    period: null,
    leftOut: [
      'Connected investment accounts only. Amounts are in the currency given with each, not added across currencies.',
      ...(unpriced > 0 ? [`${unpriced} holding(s) have no known value.`] : []),
      ...(noCost > 0
        ? [`${noCost} holding(s) have no known cost, so no gain.`]
        : []),
      ...(derived > 0
        ? [
            `${derived} holding(s) have a cost calculated from their trades, first in first out, as the broker sends none.`,
          ]
        : []),
      ...(stale.length > 0
        ? [`${stale.length} account(s) may be out of date.`]
        : []),
      ...(off.length > 0
        ? [`${off.length} account(s) do not match the broker's own total.`]
        : []),
      ...(holdings && positions.size > MAX_HOLDINGS
        ? [`Only the largest ${MAX_HOLDINGS} holdings are listed.`]
        : []),
      'A change in value over time includes money put in or taken out.',
    ],
    data: {
      totals: portfolio.totals.map(entry => ({
        currency: entry.currency.code,
        value: toNumber(entry.total),
        cash: toNumber(entry.cash),
        gainSinceBought: toNumber(entry.unrealizedGain),
      })),
      accounts: portfolio.accounts.map((entry, index) => ({
        name:
          labels.get(entry.actualAccountId ?? '') ??
          `Investment account ${index + 1} (not in this budget)`,
        currency: entry.currency.code,
        value: toNumber(entry.total),
        gainSinceBought: toNumber(entry.unrealizedGain),
        pricesFrom: entry.priceAsOf,
      })),
      ...(holdings ? { holdings: await holdingsOf(budget, portfolio) } : {}),
      valueOverTime: portfolio.history.map(({ currency, points }) => ({
        currency: currency.code,
        // The last reading of each month.
        points: points
          .filter(
            ({ date }, index) =>
              points.at(index + 1)?.date.slice(0, 7) !== date.slice(0, 7),
          )
          .slice(-13)
          .map(({ date, value }) => ({ date, value: toNumber(value) })),
      })),
    },
  };
}
