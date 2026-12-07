import { decideSync } from './decide';
import type { BudgetRow, LedgerPlan, PlannedTransaction } from './models';

function planned(patch: Partial<PlannedTransaction> = {}): PlannedTransaction {
  return {
    account: 'checking',
    date: '2026-11-10',
    amount: -1299,
    imported_id: 'big-money:tx-1',
    imported_payee: 'Fixture Cafe',
    pending: false,
    ...patch,
  };
}
function row(patch: Partial<BudgetRow> = {}): BudgetRow {
  return {
    id: 'row-1',
    account: 'checking',
    imported_id: 'big-money:tx-1',
    date: '2026-11-10',
    amount: -1299,
    cleared: true,
    pending: false,
    reconciled: false,
    tombstone: false,
    ...patch,
  };
}
function upsert(
  transaction: PlannedTransaction,
  actualTransactionId: string | null = null,
): LedgerPlan {
  return {
    upserts: [{ canonicalId: 'tx-1', actualTransactionId, transaction }],
    deletions: [],
  };
}
const nothing = {
  adds: [],
  updates: [],
  deletes: [],
  acknowledgements: [],
  acknowledgedDeletions: [],
  held: [],
};

describe('decideSync', () => {
  it('adds a transaction the budget does not have', () => {
    const transaction = planned({ pending: true });

    expect(decideSync(upsert(transaction), [])).toEqual({
      ...nothing,
      adds: [{ canonicalId: 'tx-1', transaction }],
    });
  });

  it('does nothing when the row matches and the server already knows it', () => {
    expect(decideSync(upsert(planned(), 'row-1'), [row()])).toEqual(nothing);
  });

  it('only acknowledges a row written before an interrupted sync', () => {
    expect(decideSync(upsert(planned()), [row()])).toEqual({
      ...nothing,
      acknowledgements: [{ canonicalId: 'tx-1', id: 'row-1' }],
    });
  });

  it('updates a changed pending amount and nothing else', () => {
    const decision = decideSync(
      upsert(planned({ pending: true, amount: -1550 }), 'row-1'),
      [row({ pending: true, cleared: false })],
    );

    expect(decision).toEqual({
      ...nothing,
      updates: [
        { canonicalId: 'tx-1', id: 'row-1', changes: { amount: -1550 } },
      ],
    });
  });

  it('posts a pending row in place: clears the marker, marks it cleared, takes the final amount and date', () => {
    const decision = decideSync(
      upsert(planned({ amount: -1550, date: '2026-11-12' }), 'row-1'),
      [row({ pending: true, cleared: false })],
    );

    expect(decision).toEqual({
      ...nothing,
      updates: [
        {
          canonicalId: 'tx-1',
          id: 'row-1',
          changes: {
            amount: -1550,
            date: '2026-11-12',
            pending: false,
            cleared: true,
          },
        },
      ],
    });
  });

  it('leaves a posted row the user marked uncleared alone', () => {
    expect(
      decideSync(upsert(planned(), 'row-1'), [row({ cleared: false })]),
    ).toEqual(nothing);
  });

  it('holds a locked row whose bank version differs, and still acknowledges it', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 })), [
        row({ reconciled: true }),
      ]),
    ).toEqual({
      ...nothing,
      acknowledgements: [{ canonicalId: 'tx-1', id: 'row-1' }],
      held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'locked' }],
    });
  });

  it('does not hold a locked row that already matches', () => {
    expect(
      decideSync(upsert(planned(), 'row-1'), [row({ reconciled: true })]),
    ).toEqual(nothing);
  });

  it('keeps a row the user deleted deleted', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 })), [
        row({ tombstone: true }),
      ]),
    ).toEqual({
      ...nothing,
      acknowledgements: [{ canonicalId: 'tx-1', id: 'row-1' }],
      held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'deleted-by-user' }],
    });
  });

  it('does not re-add a row the server knows about but this budget has not received yet', () => {
    expect(decideSync(upsert(planned(), 'row-1'), [])).toEqual({
      ...nothing,
      held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'missing-row' }],
    });
  });

  it('holds instead of writing when two live rows share the import ID', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 }), 'row-1'), [
        row(),
        row({ id: 'row-2' }),
      ]),
    ).toEqual({
      ...nothing,
      held: [{ canonicalId: 'tx-1', id: null, reason: 'duplicate-rows' }],
    });
  });

  it('matches only rows in the planned account', () => {
    expect(
      decideSync(upsert(planned()), [row({ account: 'savings' })]),
    ).toEqual({
      ...nothing,
      adds: [{ canonicalId: 'tx-1', transaction: planned() }],
    });
  });

  it.each([
    {
      name: 'deletes a live row, then acknowledges the deletion',
      rows: [row()],
      expected: {
        deletes: [{ canonicalId: 'tx-1', id: 'row-1' }],
        acknowledgedDeletions: ['tx-1'],
      },
    },
    {
      name: 'only acknowledges a row that is already deleted',
      rows: [row({ tombstone: true })],
      expected: { acknowledgedDeletions: ['tx-1'] },
    },
    {
      name: 'only acknowledges a row that is gone',
      rows: [],
      expected: { acknowledgedDeletions: ['tx-1'] },
    },
    {
      name: 'never deletes a locked row',
      rows: [row({ reconciled: true })],
      expected: {
        held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'locked' }],
      },
    },
  ])('removal: $name', ({ rows, expected }) => {
    const plan: LedgerPlan = {
      upserts: [],
      deletions: [{ canonicalId: 'tx-1', actualTransactionId: 'row-1' }],
    };

    expect(decideSync(plan, rows)).toEqual({ ...nothing, ...expected });
  });
});
