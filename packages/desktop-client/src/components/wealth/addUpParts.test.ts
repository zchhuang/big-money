import { describe, expect, it } from 'vitest';

import { addUpParts } from './addUpParts';

const row = {
  date: '2026-12-01',
  notes: null,
  account: 'checking',
  payee: 'Fixture Bank',
  start: false,
};
const whole = { ...row, isParent: false, parentId: null };
const parent = { ...row, isParent: true, parentId: null };

describe('addUpParts', () => {
  it('lists a payment split with a transfer at the rest of it', () => {
    // The 1,500 that moved to the loan is a transfer: the query has no row.
    const rows = [
      { ...parent, id: 'mortgage', amount: -2000 },
      { ...whole, id: 'interest', parentId: 'mortgage', amount: -500 },
    ];
    expect(addUpParts(rows)).toEqual([
      { ...row, id: 'mortgage', amount: -500 },
    ]);
  });

  it('keeps a payment split between categories as one row', () => {
    const rows = [
      { ...parent, id: 'store', amount: -90, payee: 'Fixture Store' },
      { ...whole, id: 'food', parentId: 'store', amount: -60, payee: null },
      { ...whole, id: 'soap', parentId: 'store', amount: -30, payee: null },
      { ...whole, id: 'pay', amount: 700 },
    ];
    expect(
      addUpParts(rows).map(({ id, amount, payee }) => [id, amount, payee]),
    ).toEqual([
      ['store', -90, 'Fixture Store'],
      ['pay', 700, 'Fixture Bank'],
    ]);
  });

  it('leaves out one that was all transfers', () => {
    const rows = [{ ...parent, id: 'moved', amount: -2000 }];
    expect(addUpParts(rows)).toEqual([]);
  });
});
