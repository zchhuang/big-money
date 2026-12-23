import * as monthUtils from '#shared/months';
import { q } from '#shared/query';
import type { Query } from '#shared/query';
import { NOT_VALUATION_ROWS, VALUATION_ROWS } from '#shared/valuations';
import type { AccountEntity } from '#types/models';

import { addUpParts } from './addUpParts';
import type { ChangeRow, RecentChange } from './addUpParts';
import type { TransferLeg } from './wealthModel';
import type { WealthLedger } from './wealthSources';

/** Asks the open budget: the app and a command-line reader do so differently. */
export type LedgerReader = {
  query: (query: Query) => Promise<{ data: unknown }>;
  checkBalance: (
    accountId: AccountEntity['id'],
  ) => Promise<WealthLedger['checks'][string]>;
};

async function rows<T>(reader: Pick<LedgerReader, 'query'>, query: Query) {
  const { data } = await reader.query(query);
  return data as T[];
}

// A Starting Balance or market value written from the bank's figures.
const FROM_BANK = {
  $or: [{ imported_id: { $like: 'big-money:opening:%' } }, VALUATION_ROWS],
};

// The server dates those by the UTC day, which in an American evening is
// already tomorrow here: they are today's.
function upTo<T extends { date: string }>(today: string, row: T): T {
  return row.date > today ? { ...row, date: today } : row;
}

function byDay(totals: WealthLedger['totals']): WealthLedger['totals'] {
  const days = new Map<string, WealthLedger['totals'][number]>();
  for (const row of totals) {
    const key = `${row.account}|${row.date}`;
    const known = days.get(key);
    days.set(key, known ? { ...row, amount: known.amount + row.amount } : row);
  }
  return [...days.values()];
}

/**
 * Everything `buildAccounts` needs from the budget, up to `today`, with a
 * figure the bank's data wrote for tomorrow counted today.
 */
export async function readWealthLedger(
  reader: LedgerReader,
  accountIds: ReadonlyArray<AccountEntity['id']>,
  today: string,
): Promise<WealthLedger> {
  const upToToday = { date: { $lte: today } };
  const counted = {
    $or: [
      upToToday,
      { $and: [{ date: monthUtils.addDays(today, 1) }, FROM_BANK] },
    ],
  };
  const [totals, startingRows, transfers, sourceRows, checks] =
    await Promise.all([
      rows<WealthLedger['totals'][number]>(
        reader,
        q('transactions')
          .filter(counted)
          .groupBy(['account', 'date'])
          .select(['account', 'date', { amount: { $sum: '$amount' } }]),
      ),
      rows<WealthLedger['startingRows'][number]>(
        reader,
        q('transactions')
          .filter({ ...counted, starting_balance_flag: true })
          .select(['account', 'date', 'amount']),
      ),
      rows<TransferLeg>(
        reader,
        q('transactions')
          .filter({ ...upToToday, transfer_id: { $ne: null } })
          .select(['id', 'account', 'date', 'amount', 'transfer_id']),
      ),
      rows<WealthLedger['sourceRows'][number]>(
        reader,
        q('transactions')
          .filter(FROM_BANK)
          .select(['account', 'imported_id', 'date', 'amount']),
      ),
      Promise.all(
        accountIds.map(
          async accountId =>
            [accountId, await reader.checkBalance(accountId)] as const,
        ),
      ),
    ]);
  return {
    totals: byDay(totals.map(row => upTo(today, row))),
    startingRows: startingRows.map(row => upTo(today, row)),
    transfers,
    sourceRows,
    checks: Object.fromEntries(checks),
    today,
  };
}

/**
 * Changes after the first day, up to and with the second. A move in the market
 * is no transaction: it shows under Investments.
 */
export async function readChanges(
  reader: Pick<LedgerReader, 'query'>,
  after: string,
  upTo: string,
): Promise<RecentChange[]> {
  return addUpParts(
    await rows<ChangeRow>(
      reader,
      q('transactions')
        .filter({
          $and: [{ date: { $gt: after } }, { date: { $lte: upTo } }],
          transfer_id: null,
          ...NOT_VALUATION_ROWS,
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
    ),
  );
}
