import type { Overlap } from '@actual-app/core/server/financial-sync/history-preview';

import { afterImport, initialDecisions } from './mappingPreviewModel';

function overlap(
  kind: Overlap['kind'],
  amount: number,
  rows: Array<[string, string | null]>,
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
const balances = {
  bank: 100000,
  account: -3000,
  adds: -3000,
  follows: 0,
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
      merged: false,
      account: -3000 - 3000 + 2000,
      pending: 0,
    });
  });

  it('writes it one sync later when a hand-entered row merges', () => {
    // The sync reads the account before the merge gives the row the bank's
    // ID, so the first holds the opening and the next writes it.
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
      merged: true,
      account: -3000 - 3000 + 1000 + 2000,
      pending: 0,
    });
  });

  it('keeps pending rows apart, and counts rows that follow the bank', () => {
    const overlaps = [
      overlap('adopt', -2000, [['file', 'ofx-1']], undefined, true),
    ];
    expect(
      afterImport(
        {
          ownRowsOutside: 0,
          balances: { ...balances, follows: -150, pending: -2500 },
        },
        overlaps,
        initialDecisions(overlaps),
      ),
    ).toMatchObject({ account: -3000 - 3000 - 150, pending: -2500 + 2000 });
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
