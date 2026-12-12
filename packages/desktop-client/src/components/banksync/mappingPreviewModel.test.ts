import type { Overlap } from '@actual-app/core/server/financial-sync/history-preview';

import { afterImport, initialDecisions } from './mappingPreviewModel';

function overlap(
  kind: Overlap['kind'],
  amount: number,
  rows: Array<[string, string | null, boolean?]>,
  reasons?: Overlap['reasons'],
  pending = false,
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
      pending,
    },
    rows: rows.map(([id, importedId, rowPending = false]) => ({
      id,
      date: '2026-11-05',
      amount,
      payee: null,
      importedId,
      split: false,
      pending: rowPending,
    })),
  };
}
const balances = {
  bank: 100000,
  account: -3000,
  adds: -3000,
  follows: 0,
  amountsChanged: 0,
  pending: 0,
};

describe('afterImport', () => {
  it("writes the opening at the first sync when every row of the user's own is kept", () => {
    const overlaps = [overlap('adopt', -2000, [['file', 'ofx-1']])];
    expect(
      afterImport(
        { ownRowsOutside: 0, balances },
        overlaps,
        initialDecisions(overlaps),
      ),
    ).toEqual({
      ownRemains: false,
      account: -3000 - 3000 + 2000,
      pending: 0,
    });
  });

  it("counts a merged hand-entered row as the bank's, as the sync does", () => {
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
    ).toEqual({
      ownRemains: false,
      account: -3000 - 3000 + 1000 + 2000,
      pending: 0,
    });
  });

  it("moves a kept row to the bank's status, as the sync copies it", () => {
    // A posted file row kept for a pending charge turns pending: it leaves
    // posted, and the charge (in the pending adds) is the row from now on.
    const pendingCharge = [
      overlap('adopt', -2000, [['file', 'ofx-1']], undefined, true),
    ];
    expect(
      afterImport(
        {
          ownRowsOutside: 0,
          balances: { ...balances, follows: -150, pending: -2500 },
        },
        pendingCharge,
        initialDecisions(pendingCharge),
      ),
    ).toMatchObject({ account: -3000 - 3000 - 150 + 2000, pending: -2500 });
    // A pending row of the user's taken by a posted charge leaves pending.
    const posted = [overlap('merges', -2000, [['hand', null, true]])];
    expect(
      afterImport(
        { ownRowsOutside: 0, balances: { ...balances, pending: -2000 } },
        posted,
        initialDecisions(posted),
      ),
    ).toMatchObject({ account: -3000 - 3000, pending: 0 });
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
    ).toMatchObject({ ownRemains: true, account: -3000 - 3000 });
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
    ).toMatchObject({ ownRemains: true, account: -3000 - 3000 + 2000 });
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
    ).toMatchObject({ ownRemains: true, account: -3000 - 3000 + 800 });
  });
});
