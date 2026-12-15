import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { q } from '@actual-app/core/shared/query';
import type { AccountEntity } from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

import { aqlQuery } from '#queries/aqlQuery';

import type { TransferLeg } from './wealthModel';
import type { WealthLedger, WealthSources } from './wealthSources';

// As the portfolio and the inbox: no server behind this budget, or no bank
// connections on it, is not a failure. The page works from the budget alone.
const NOT_SERVED = new Set([
  'unauthorized',
  'budget-not-synced',
  'no-server',
  'financial-not-configured',
  'financial-invalid-configuration',
  'plaid-not-configured',
]);

/** A failure the page shows with its reason. */
export class WealthSourcesError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

function served<T>(result: { data: T } | { error: string }, fallback: T): T {
  if (!('error' in result)) return result.data;
  if (NOT_SERVED.has(result.error)) return fallback;
  throw new WealthSourcesError(result.error);
}

/** A change to what the person owns or owes, not a move between accounts. */
export type RecentChange = {
  id: string;
  date: string;
  amount: number;
  payee: string | null;
  notes: string | null;
  account: AccountEntity['id'];
};

export const RECENT_DAYS = 30;
const RECENT_COUNT = 5;

export type BudgetSummary = {
  month: string;
  spent: number;
  budgeted: number;
  /** Categories past their balance, worst first. */
  over: string[];
};

export const wealthQueries = {
  all: () => ['wealth'],
  ledger: (accountIds: ReadonlyArray<AccountEntity['id']>) =>
    queryOptions<WealthLedger>({
      queryKey: [...wealthQueries.all(), 'ledger', accountIds],
      queryFn: async () => {
        const today = monthUtils.currentDay();
        const upToToday = { date: { $lte: today } };
        const [totals, startingRows, transfers, sourceRows, checks] =
          await Promise.all([
            aqlQuery(
              q('transactions')
                .filter(upToToday)
                .groupBy(['account', 'date'])
                .select(['account', 'date', { amount: { $sum: '$amount' } }]),
            ).then(({ data }: { data: WealthLedger['totals'] }) => data),
            aqlQuery(
              q('transactions')
                .filter({ ...upToToday, starting_balance_flag: true })
                .select(['account', 'date', 'amount']),
            ).then(({ data }: { data: WealthLedger['startingRows'] }) => data),
            aqlQuery(
              q('transactions')
                .filter({ ...upToToday, transfer_id: { $ne: null } })
                .select(['id', 'account', 'date', 'amount', 'transfer_id']),
            ).then(({ data }: { data: TransferLeg[] }) => data),
            aqlQuery(
              q('transactions')
                .filter({
                  $or: [
                    { imported_id: { $like: 'big-money:opening:%' } },
                    { imported_id: { $like: 'big-money:valuation:%' } },
                  ],
                })
                .select(['account', 'imported_id']),
            ).then(({ data }: { data: WealthLedger['sourceRows'] }) => data),
            Promise.all(
              accountIds.map(
                async accountId =>
                  [
                    accountId,
                    await send('financial-balance-check', { accountId }),
                  ] as const,
              ),
            ),
          ]);
        return {
          totals,
          startingRows,
          transfers,
          sourceRows,
          checks: Object.fromEntries(checks),
          today,
        };
      },
    }),
  recent: () =>
    queryOptions<RecentChange[]>({
      queryKey: [...wealthQueries.all(), 'recent'],
      queryFn: async () => {
        const today = monthUtils.currentDay();
        const { data }: { data: Array<RecentChange & { start: boolean }> } =
          await aqlQuery(
            q('transactions')
              .filter({
                $and: [
                  { date: { $gt: monthUtils.subDays(today, RECENT_DAYS) } },
                  { date: { $lte: today } },
                ],
                transfer_id: null,
              })
              .options({ splits: 'none' })
              .select([
                'id',
                'date',
                'amount',
                'notes',
                'account',
                { payee: 'payee.name' },
                { start: 'starting_balance_flag' },
              ]),
          );
        return data
          .filter(row => !row.start && row.amount !== 0)
          .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
          .slice(0, RECENT_COUNT)
          .sort((a, b) => b.date.localeCompare(a.date));
      },
    }),
  reviewCount: () =>
    queryOptions<number>({
      queryKey: [...wealthQueries.all(), 'review-count'],
      queryFn: async () => (await send('categorization-queue')).items.length,
    }),
  budget: (budgetType: 'envelope' | 'tracking') =>
    queryOptions<BudgetSummary>({
      queryKey: [...wealthQueries.all(), 'budget', budgetType],
      queryFn: async () => {
        const month = monthUtils.currentMonth();
        const [cells, categories] = await Promise.all([
          budgetType === 'tracking'
            ? send('tracking-budget-month', { month })
            : send('envelope-budget-month', { month }),
          send('get-categories'),
        ]);
        const figures = new Map(
          cells.map(({ name, value }) => [
            name.slice(name.indexOf('!') + 1),
            Number(value) || 0,
          ]),
        );
        const figure = (name: string) => figures.get(name) ?? 0;
        return {
          month,
          // Spending is stored negative, and so is the envelope budget.
          spent: Math.max(0, -figure('total-spent')),
          budgeted: Math.abs(figure('total-budgeted')),
          over: categories.list
            .map(({ id, name }) => ({ name, left: figure(`leftover-${id}`) }))
            .filter(({ left }) => left < 0)
            .sort((a, b) => a.left - b.left)
            .map(({ name }) => name),
        };
      },
    }),
  sources: () =>
    queryOptions<WealthSources>({
      queryKey: [...wealthQueries.all(), 'sources'],
      queryFn: async () => {
        const [accounts, connections, portfolio] = await Promise.all([
          send('financial-accounts-get'),
          send('bank-connections-get'),
          send('portfolio-overview-get'),
        ]);
        return {
          accounts: served(accounts, []),
          connections: served(connections, []),
          portfolio: served(portfolio, null),
        };
      },
      // Balances and freshness change when the server refreshes.
      refetchOnWindowFocus: true,
      staleTime: 60_000,
      retry: false,
    }),
};
