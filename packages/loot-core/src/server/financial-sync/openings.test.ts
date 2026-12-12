import type { LedgerPlan, LedgerPlanOpening } from '#types/models';

import type { BudgetRow } from './models';
import { checkBalances, decideOpenings } from './openings';

const openAccounts = new Set(['checking', 'savings']);

function opening(
  patch: Partial<LedgerPlanOpening['transaction']> = {},
  financialAccountId = 'bank-1',
  actualTransactionId: string | null = null,
): LedgerPlanOpening {
  return {
    financialAccountId,
    actualTransactionId,
    transaction: {
      account: 'checking',
      date: '2026-11-01',
      amount: 50000,
      imported_id: `big-money:opening:${financialAccountId}`,
      imported_payee: 'Starting Balance',
      pending: false,
      ...patch,
    },
  };
}
function row(patch: Partial<BudgetRow> = {}): BudgetRow {
  return {
    id: 'opening-row',
    account: 'checking',
    imported_id: 'big-money:opening:bank-1',
    date: '2026-11-01',
    amount: 50000,
    cleared: true,
    pending: false,
    reconciled: false,
    tombstone: false,
    is_parent: false,
    ...patch,
  };
}
function decide(
  openings: LedgerPlanOpening[],
  rows: BudgetRow[],
  ownHistory: string[] = [],
  upserts: LedgerPlan['upserts'] = [],
) {
  return decideOpenings(
    openings,
    rows,
    openAccounts,
    new Set(ownHistory),
    upserts,
  );
}

describe('decideOpenings', () => {
  it('adds an opening row to an account that holds only bank rows', () => {
    expect(decide([opening()], [])).toEqual({
      adds: [opening()],
      updates: [],
      acknowledgements: [],
      held: [],
    });
  });

  it('adds none to an account with rows of its own, or for a zero balance', () => {
    expect(decide([opening()], [], ['checking'])).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [],
      held: [{ financialAccountId: 'bank-1', id: null, reason: 'own-history' }],
    });
    expect(decide([opening({ amount: 0 })], [])).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [],
      held: [],
    });
  });

  it('follows the bank: a new amount or date updates the row, wherever the user moved it', () => {
    const decision = decide(
      [opening({ amount: 42000, date: '2026-10-15' })],
      // Rows of its own written since do not stop an opening already there.
      [row({ account: 'savings' })],
      ['checking', 'savings'],
    );
    expect(decision).toEqual({
      adds: [],
      acknowledgements: [{ financialAccountId: 'bank-1', id: 'opening-row' }],
      updates: [
        {
          canonicalId: 'opening:bank-1',
          id: 'opening-row',
          changes: { amount: 42000, date: '2026-10-15' },
          isParent: false,
        },
      ],
      held: [],
    });
    expect(decide([opening()], [row()])).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [{ financialAccountId: 'bank-1', id: 'opening-row' }],
      held: [],
    });
    // Already acknowledged: nothing to do.
    expect(decide([opening({}, 'bank-1', 'opening-row')], [row()])).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [],
      held: [],
    });
  });

  it('never changes a reconciled or split opening, and never brings back a deleted one', () => {
    const changed = [opening({ amount: 1 })];
    expect(decide(changed, [row({ reconciled: true })]).held).toEqual([
      { financialAccountId: 'bank-1', id: 'opening-row', reason: 'locked' },
    ]);
    expect(decide(changed, [row({ is_parent: true })]).held).toEqual([
      { financialAccountId: 'bank-1', id: 'opening-row', reason: 'split' },
    ]);
    expect(decide(changed, [row({ tombstone: true })])).toEqual({
      adds: [],
      updates: [],
      // Acknowledged even when deleted, so no other device writes another.
      acknowledgements: [{ financialAccountId: 'bank-1', id: 'opening-row' }],
      held: [
        {
          financialAccountId: 'bank-1',
          id: 'opening-row',
          reason: 'deleted-by-user',
        },
      ],
    });
  });

  it('adds none while another device holds rows this budget has not synced', () => {
    const upsert = (account: string) => ({
      canonicalId: 'tx-1',
      actualTransactionId: 'row-from-other-device',
      transaction: {
        ...opening().transaction,
        account,
        imported_id: 'big-money:tx-1',
      },
    });
    // That device may have written the opening too.
    expect(decide([opening()], [], [], [upsert('checking')])).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [],
      held: [{ financialAccountId: 'bank-1', id: null, reason: 'missing-row' }],
    });
    // Once its rows arrive, or for another account, the opening is added.
    expect(
      decide(
        [opening()],
        [
          row({
            id: 'row-from-other-device',
            imported_id: 'big-money:tx-1',
            amount: 1,
          }),
        ],
        [],
        [upsert('checking')],
      ).adds,
    ).toEqual([opening()]);
    expect(decide([opening()], [], [], [upsert('savings')]).adds).toEqual([
      opening(),
    ]);
  });

  it('writes no opening another device already wrote, even for an account with no bank rows', () => {
    // The server knows the opening's row; this budget has not received it.
    expect(decide([opening({}, 'bank-1', 'row-on-other-device')], [])).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [],
      held: [
        {
          financialAccountId: 'bank-1',
          id: 'row-on-other-device',
          reason: 'missing-row',
        },
      ],
    });
    // A row of this budget carrying the opening's import ID is a second
    // copy: the one the server knows is still on its way.
    expect(
      decide([opening({}, 'bank-1', 'row-on-other-device')], [row()]).held,
    ).toEqual([
      { financialAccountId: 'bank-1', id: null, reason: 'duplicate-rows' },
    ]);
  });

  it('follows the acknowledged row when two devices both wrote one', () => {
    const acknowledged = opening({ amount: 42000 }, 'bank-1', 'first');
    const copy = row({ id: 'second' });
    // Both live: the acknowledged one follows the bank; the copy is left.
    expect(decide([acknowledged], [row({ id: 'first' }), copy])).toEqual({
      adds: [],
      updates: [
        {
          canonicalId: 'opening:bank-1',
          id: 'first',
          changes: { amount: 42000 },
          isParent: false,
        },
      ],
      acknowledgements: [],
      held: [],
    });
    // The user deleted the acknowledged one: it stays deleted, and the copy
    // is not taken for it.
    expect(
      decide([acknowledged], [row({ id: 'first', tombstone: true }), copy]),
    ).toEqual({
      adds: [],
      updates: [],
      acknowledgements: [],
      held: [
        {
          financialAccountId: 'bank-1',
          id: 'first',
          reason: 'deleted-by-user',
        },
      ],
    });
  });

  it('holds an opening for a closed account and one with two live rows', () => {
    expect(decide([opening({ account: 'closed' })], []).held).toEqual([
      { financialAccountId: 'bank-1', id: null, reason: 'account-unavailable' },
    ]);
    expect(
      decide([opening({ amount: 1 })], [row(), row({ id: 'copy' })]).held,
    ).toEqual([
      { financialAccountId: 'bank-1', id: null, reason: 'duplicate-rows' },
    ]);
  });
});

describe('checkBalances', () => {
  it('compares the bank with the budget without pending rows, and reports the pending total', () => {
    expect(
      checkBalances(
        [
          {
            account: 'checking',
            bankBalance: 100000,
            asOf: '2026-11-20T08:00:00Z',
            unavailable: [],
          },
          {
            account: 'savings',
            bankBalance: null,
            asOf: null,
            unavailable: [
              { financialAccountId: 'bank-2', reason: 'balance-unknown' },
            ],
          },
        ],
        new Map([
          ['checking', { posted: 98701, pending: -500 }],
          ['savings', { posted: 2500, pending: 0 }],
        ]),
      ),
    ).toEqual([
      {
        account: 'checking',
        bankBalance: 100000,
        budgetBalance: 98701,
        pending: -500,
        difference: -1299,
        asOf: '2026-11-20T08:00:00Z',
        unavailable: [],
      },
      {
        account: 'savings',
        bankBalance: null,
        budgetBalance: 2500,
        pending: 0,
        difference: null,
        asOf: null,
        unavailable: [
          { financialAccountId: 'bank-2', reason: 'balance-unknown' },
        ],
      },
    ]);
  });

  it('counts an account with no rows as holding nothing', () => {
    expect(
      checkBalances(
        [{ account: 'checking', bankBalance: 0, asOf: 'x', unavailable: [] }],
        new Map(),
      )[0],
    ).toMatchObject({ budgetBalance: 0, pending: 0, difference: 0 });
  });
});
