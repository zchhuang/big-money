import type { Overlap } from '@actual-app/core/server/financial-sync/history-preview';

import { afterImport, initialDecisions } from './mappingPreviewModel';

function overlap(
  kind: Overlap['kind'],
  amount: number,
  rows: Array<[string, string | null]>,
  reasons?: Overlap['reasons'],
): Overlap {
  return {
    kind,
    reasons,
    transaction: {
      account: 'acct',
      date: '2026-11-05',
      amount,
      imported_id: `big-money:${rows[0][0]}`,
      imported_payee: 'Bank',
      pending: false,
    },
    rows: rows.map(([id, importedId]) => ({
      id,
      date: '2026-11-05',
      amount,
      payee: null,
      importedId,
      split: false,
    })),
  };
}
const balances = { bank: 100000, account: -3000, adds: -3000 };

describe('afterImport', () => {
  it("writes the opening when every row of the user's own takes a bank transaction", () => {
    const overlaps = [
      overlap('merges', -1000, [['hand', null]]),
      overlap('adopt', -2000, [['file', 'ofx-1']]),
    ];
    expect(
      afterImport(
        { ownRowsOutside: 0, balances },
        overlaps,
        initialDecisions(overlaps),
      ),
    ).toEqual({ ownRemains: false, account: -3000 });
  });

  it("keeps the starting balance the user's when a row of theirs meets no bank transaction", () => {
    expect(afterImport({ ownRowsOutside: 1, balances }, [], {})).toMatchObject({
      ownRemains: true,
    });
  });

  it('adds the bank transaction beside a row the user lets go, and the row stays theirs', () => {
    const overlaps = [overlap('adopt', -2000, [['file', 'ofx-1']])];
    expect(
      afterImport({ ownRowsOutside: 0, balances }, overlaps, { 0: null }),
    ).toEqual({ ownRemains: true, account: -3000 - 3000 });
  });

  it("leaves out a bank transaction Actual merges into a reconciled row, which stays the user's", () => {
    const overlaps = [
      overlap('held', -2000, [['reconciled', null]], ['reconciled']),
    ];
    expect(
      afterImport(
        { ownRowsOutside: 0, balances },
        overlaps,
        initialDecisions(overlaps),
      ),
    ).toEqual({ ownRemains: true, account: -3000 - 3000 + 2000 });
  });

  it("keeps the rows not chosen in a choice the user's", () => {
    const overlaps = [
      overlap('choose', -800, [
        ['first', 'ofx-1'],
        ['second', 'ofx-2'],
      ]),
    ];
    expect(
      afterImport({ ownRowsOutside: 0, balances }, overlaps, { 0: 'second' }),
    ).toEqual({ ownRemains: true, account: -3000 - 3000 + 800 });
  });
});
