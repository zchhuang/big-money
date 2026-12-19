import { q } from '#shared/query';

/** What counts in a budget: its own accounts, a split by its parts. */
export function getHistoryQuery(start: string, end: string) {
  return q('transactions')
    .filter({
      $and: [{ date: { $gte: start } }, { date: { $lte: end } }],
      'account.offbudget': false,
    })
    .options({ splits: 'inline' })
    .select([
      'id',
      'date',
      'amount',
      'account',
      'category',
      'payee',
      'schedule',
      { payeeName: 'payee.name' },
      { transferId: 'transfer_id' },
      { isStartingBalance: 'starting_balance_flag' },
      // The other side of a transfer is off budget: money moved (L064).
      { isToOffBudget: 'payee.transfer_acct.offbudget' },
    ]);
}

/** The budget's accounts that were in use before the history begins. */
export function getOlderAccountsQuery(start: string) {
  return q('transactions')
    .filter({ date: { $lt: start }, 'account.offbudget': false })
    .groupBy('account')
    .select(['account', { count: { $count: '$id' } }]);
}
