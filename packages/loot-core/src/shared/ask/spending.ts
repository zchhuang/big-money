import * as monthUtils from '#shared/months';
import { q } from '#shared/query';

import type { AskBudget } from './budget';
import { askError } from './models';
import type { Answered } from './models';
import { matchName } from './text';

export const SPENDING_BY = [
  'category',
  'group',
  'month',
  'account',
  'payee',
] as const;
export type SpendingBy = (typeof SPENDING_BY)[number];

type Row = {
  id: string;
  date: string;
  amount: number;
  account: string;
  category: string | null;
  payee: string | null;
  notes: string | null;
  start: boolean;
  transfer: string | null;
};

export type RowFilter = {
  from?: string;
  to?: string;
  category?: string;
  payee?: string;
  account?: string;
};

type Named = { id: string; name: string | null };
type Category = Named & { group: string; isIncome: boolean };

const MAX_GROUPS = 40;

function period(budget: AskBudget, { from, to }: RowFilter) {
  const end = to ?? budget.today;
  const start = from ?? monthUtils.firstDayOfMonth(monthUtils.getMonth(end));
  if (start > end) throw askError(`${start} is after ${end}.`);
  return { from: start, to: end };
}

async function readCategories(budget: AskBudget): Promise<Category[]> {
  return (await budget.categories()).flatMap(group =>
    (group.categories ?? []).map(({ id, name }) => ({
      id,
      name,
      group: group.name,
      isIncome: Boolean(group.is_income),
    })),
  );
}

/**
 * The money in and out of the accounts on budget, as the budget counts it: a
 * split by its parts, and no move between accounts unless it has a category,
 * as a payment to an account off budget can.
 */
async function readRows(budget: AskBudget, filter: RowFilter) {
  const [labels, accounts, categories] = await Promise.all([
    budget.labels(),
    budget.accounts(),
    readCategories(budget),
  ]);
  const onBudget = accounts.filter(({ offbudget }) => offbudget !== 1);
  const wantedAccounts = filter.account
    ? matchName(onBudget, ({ id }) => labels.get(id) ?? null, filter.account)
    : onBudget;
  if (filter.account && wantedAccounts.length === 0) {
    throw askError('No account on budget has that name.');
  }
  let wanted: Set<string> | null = null;
  if (filter.category) {
    const ofCategory = matchName(categories, c => c.name, filter.category);
    const found =
      ofCategory.length > 0
        ? ofCategory
        : matchName(categories, c => c.group, filter.category);
    if (found.length === 0) {
      throw askError('No category or category group has that name.');
    }
    wanted = new Set(found.map(({ id }) => id));
  }
  const { from, to } = period(budget, filter);
  const rows = await budget.rows<Row>(
    q('transactions')
      .filter({
        $and: [{ date: { $gte: from } }, { date: { $lte: to } }],
        account: { $oneof: wantedAccounts.map(({ id }) => id) },
      })
      .select([
        'id',
        'date',
        'amount',
        'account',
        'category',
        'notes',
        { payee: 'payee.name' },
        { start: 'starting_balance_flag' },
        { transfer: 'transfer_id' },
      ]),
  );
  const byId = new Map(categories.map(entry => [entry.id, entry]));
  const payees = filter.payee
    ? new Set(
        matchName(
          [...new Set(rows.map(({ payee }) => payee))],
          name => name,
          filter.payee,
        ),
      )
    : null;
  const matched = rows
    .filter(
      ({ amount, category, transfer, payee }) =>
        amount !== 0 &&
        (category !== null || transfer === null) &&
        (wanted === null || (category !== null && wanted.has(category))) &&
        (payees === null || payees.has(payee)),
    )
    .map(row => ({
      ...row,
      category: row.category === null ? null : (byId.get(row.category) ?? null),
    }));
  return {
    period: { from, to },
    labels,
    rows: matched,
    /** How the names asked for were understood. */
    matched: {
      ...(wanted
        ? {
            categories: await Promise.all(
              [...wanted]
                .slice(0, 20)
                .map(id => budget.text(byId.get(id)?.name)),
            ),
          }
        : {}),
      ...(payees ? { payees: payees.size } : {}),
    },
  };
}

function collect<T>(entries: readonly T[], keyOf: (entry: T) => string) {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
}

type Found = Awaited<ReturnType<typeof readRows>>['rows'][number];

const addUp = (rows: readonly Found[]) =>
  rows.reduce((total, { amount }) => total + amount, 0);
const isSpending = ({ category }: Found) =>
  category !== null && !category.isIncome;
const isIncome = ({ category }: Found) => category?.isIncome === true;

/** What was spent and what came in over any dates, divided as asked. */
export async function spending(
  budget: AskBudget,
  {
    by,
    monthly = false,
    ...filter
  }: RowFilter & {
    by?: SpendingBy;
    monthly?: boolean;
  } = {},
): Promise<Answered> {
  if (by === 'payee' && !budget.privacy.rows) {
    throw askError(
      'Payee names are not shared: this is set to totals only. Ask by category, or name one payee with the "payee" filter.',
    );
  }
  const { money } = await budget.currency();
  const { rows, period, labels, matched } = await readRows(budget, filter);
  const spent = rows.filter(isSpending);
  const uncategorized = rows.filter(
    ({ category, start }) => category === null && !start,
  );
  const starts = rows.filter(({ start }) => start);

  const keyOf = (row: Found): string => {
    switch (by) {
      case 'group':
        return row.category?.group ?? '';
      case 'month':
        return row.date.slice(0, 7);
      case 'account':
        return labels.get(row.account) ?? '';
      case 'payee':
        return row.payee ?? '';
      default:
        return row.category?.id ?? '';
    }
  };
  async function nameOf(key: string, first: Found) {
    if (by === 'month' || by === 'account') return key;
    if (by === 'category') return budget.text(first.category?.name);
    return (await budget.text(key)) ?? 'No payee';
  }
  const groups = collect(by ? spent : [], keyOf);
  const sorted = [...groups].sort(([a, x], [b, y]) =>
    by === 'month' ? a.localeCompare(b) : addUp(x) - addUp(y),
  );

  const leftOut = [
    'Counts accounts on budget only, and no moves between them. Refunds are taken off what was spent.',
  ];
  if (uncategorized.length > 0) {
    leftOut.push(
      `${uncategorized.length} transaction(s) have no category: they are in "uncategorized", not in "spent" or "income".`,
    );
  }
  if (starts.length > 0) {
    leftOut.push(
      'Income includes starting balances of accounts added in this period; "startingBalances" says how much.',
    );
  }
  if (sorted.length > MAX_GROUPS) {
    leftOut.push(
      `Only the largest ${MAX_GROUPS} of ${sorted.length} are listed; the totals count all.`,
    );
  }
  if (period.to > budget.today) {
    leftOut.push('The period is not over.');
  }
  const months = (list: readonly Found[]) =>
    Object.fromEntries(
      [...collect(list, ({ date }) => date.slice(0, 7))]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, entries]) => [month, money(0 - addUp(entries))]),
    );
  return {
    period,
    leftOut,
    data: {
      ...(Object.keys(matched).length > 0 ? { matched } : {}),
      spent: money(0 - addUp(spent)),
      income: money(addUp(rows.filter(isIncome))),
      uncategorized: {
        count: uncategorized.length,
        out: money(0 - addUp(uncategorized.filter(({ amount }) => amount < 0))),
        in: money(addUp(uncategorized.filter(({ amount }) => amount > 0))),
      },
      ...(starts.length > 0 ? { startingBalances: money(addUp(starts)) } : {}),
      ...(by
        ? {
            by,
            items: await Promise.all(
              sorted.slice(0, MAX_GROUPS).map(async ([key, entries]) => ({
                name: await nameOf(key, entries[0]),
                spent: money(0 - addUp(entries)),
                count: entries.length,
                ...(monthly && by !== 'month'
                  ? { byMonth: months(entries) }
                  : {}),
              })),
            ),
          }
        : {}),
    },
  };
}

export const TRANSACTION_SORTS = ['largest', 'newest'] as const;

/** Single transactions. Only when the person allowed rows. */
export async function transactions(
  budget: AskBudget,
  {
    sort = 'largest',
    limit = 10,
    ...filter
  }: RowFilter & {
    sort?: (typeof TRANSACTION_SORTS)[number];
    limit?: number;
  } = {},
): Promise<Answered> {
  if (!budget.privacy.rows) {
    throw askError('Single transactions are not shared: totals only.');
  }
  const { money } = await budget.currency();
  const { rows, period, labels, matched } = await readRows(budget, filter);
  const list = rows
    .filter(row => !isIncome(row) && !row.start)
    .sort((a, b) =>
      sort === 'newest' ? b.date.localeCompare(a.date) : a.amount - b.amount,
    );
  return {
    period,
    leftOut: [
      'Leaves out income and moves between accounts on budget. A split payment is listed by its parts.',
      ...(list.length > limit
        ? [`${list.length - limit} more are not listed.`]
        : []),
    ],
    data: {
      ...(Object.keys(matched).length > 0 ? { matched } : {}),
      count: list.length,
      transactions: await Promise.all(
        list.slice(0, limit).map(async row => ({
          date: row.date,
          amount: money(row.amount),
          payee: await budget.text(row.payee),
          category: await budget.text(row.category?.name),
          account: labels.get(row.account),
          notes: await budget.text(row.notes),
        })),
      ),
    },
  };
}
