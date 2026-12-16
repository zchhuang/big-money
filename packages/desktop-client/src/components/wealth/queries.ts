import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { q } from '@actual-app/core/shared/query';
import type { AccountEntity } from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

import { aqlQuery } from '#queries/aqlQuery';

import { addUpParts } from './addUpParts';
import type { ChangeRow } from './addUpParts';
import type { TransferLeg } from './wealthModel';
import type { WealthLedger, WealthSources } from './wealthSources';

// As the portfolio and the inbox: no server behind this budget, or no bank
// connections on it, is not a failure. The page works from the budget alone.
// A session that ended is one: the accounts are there, and cannot be read.
const NOT_SERVED = new Set([
  'budget-not-synced',
  'no-server',
  'financial-not-configured',
  'financial-invalid-configuration',
  'plaid-not-configured',
]);

/**
 * One of the server's answers: what it said, `none` when nothing serves it,
 * or why it failed, with the last answer this session had, if any.
 */
async function readPart<T, None>(
  request: Promise<{ data: T } | { error: string }>,
  none: None,
  last: T | None | null,
): Promise<{ data: T | None | null; failure: string | null }> {
  let failure: string;
  try {
    const result = await request;
    if (!('error' in result)) return { data: result.data, failure: null };
    if (NOT_SERVED.has(result.error)) return { data: none, failure: null };
    failure = result.error;
  } catch {
    failure = 'internal';
  }
  return { data: last, failure };
}

/** A change to what the person owns or owes, not a move between accounts. */
export type RecentChange = {
  id: string;
  date: string;
  amount: number;
  payee: string | null;
  notes: string | null;
  account: AccountEntity['id'];
  /** Marked as a starting balance. */
  start: boolean;
};

export const RECENT_DAYS = 30;

export type BudgetSummary = {
  month: string;
  spent: number;
  budgeted: number;
  /** Categories past their balance, worst first. */
  over: string[];
};

async function readChanges(
  after: string,
  upTo: string,
): Promise<RecentChange[]> {
  const { data }: { data: ChangeRow[] } = await aqlQuery(
    q('transactions')
      .filter({
        $and: [{ date: { $gt: after } }, { date: { $lte: upTo } }],
        transfer_id: null,
      })
      .options({ splits: 'all' })
      .select([
        'id',
        'date',
        'amount',
        'notes',
        'account',
        { payee: 'payee.name' },
        { start: 'starting_balance_flag' },
        { isParent: 'is_parent' },
        { parentId: 'parent_id' },
      ]),
  );
  return addUpParts(data);
}

export const wealthQueries = {
  all: () => ['wealth'],
  ledgers: () => [...wealthQueries.all(), 'ledger'],
  ledger: (accountIds: ReadonlyArray<AccountEntity['id']>) =>
    queryOptions<WealthLedger>({
      queryKey: [...wealthQueries.ledgers(), accountIds],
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
      queryFn: () => {
        const today = monthUtils.currentDay();
        return readChanges(monthUtils.subDays(today, RECENT_DAYS), today);
      },
    }),
  /** Changes after the first day, up to and with the second. */
  changes: (after: string, upTo: string) =>
    queryOptions<RecentChange[]>({
      queryKey: [...wealthQueries.all(), 'changes', after, upTo],
      queryFn: () => readChanges(after, upTo),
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
      // Each answer stands alone: one that fails takes nothing else with it.
      queryFn: async ({ client, queryKey }) => {
        const last = client.getQueryData<WealthSources>(queryKey);
        const [accounts, connections, portfolio] = await Promise.all([
          readPart(send('financial-accounts-get'), [], last?.accounts ?? null),
          readPart(send('bank-connections-get'), [], last?.connections ?? null),
          readPart(
            send('portfolio-overview-get'),
            null,
            last?.portfolio ?? null,
          ),
        ]);
        return {
          accounts: accounts.data,
          connections: connections.data,
          portfolio: portfolio.data,
          failures: [
            { part: 'accounts', reason: accounts.failure },
            { part: 'connections', reason: connections.failure },
            { part: 'portfolio', reason: portfolio.failure },
          ].filter(
            (entry): entry is WealthSources['failures'][number] =>
              entry.reason !== null,
          ),
        };
      },
      // Balances and freshness change when the server refreshes.
      refetchOnWindowFocus: true,
      staleTime: 60_000,
      retry: false,
    }),
};
