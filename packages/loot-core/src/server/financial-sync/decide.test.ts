import type { LedgerPlan, PlannedTransaction } from '#types/models';

import { decideSync as decideWith } from './decide';
import type { BudgetRow } from './models';

const openAccounts = new Set(['checking', 'savings']);
function decideSync(plan: LedgerPlan, rows: BudgetRow[]) {
  return decideWith(plan, rows, openAccounts);
}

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
    is_parent: false,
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
    excluded: [],
  };
}
function removal(
  actualTransactionId: string | null,
  removalAcknowledged = false,
): LedgerPlan {
  return {
    upserts: [],
    deletions: [
      {
        canonicalId: 'tx-1',
        actualTransactionId,
        importedId: 'big-money:tx-1',
        removalAcknowledged,
      },
    ],
    excluded: [],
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
  it('holds a bank change to a row in a closed account', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 }), 'row-1'), [
        row({ account: 'closed-account' }),
      ]),
    ).toEqual({
      ...nothing,
      held: [
        { canonicalId: 'tx-1', id: 'row-1', reason: 'account-unavailable' },
      ],
    });
  });

  it('holds a new row whose account is closed, deleted or missing', () => {
    expect(
      decideSync(upsert(planned({ account: 'closed-account' })), []),
    ).toEqual({
      ...nothing,
      held: [{ canonicalId: 'tx-1', id: null, reason: 'account-unavailable' }],
    });
  });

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
        {
          canonicalId: 'tx-1',
          id: 'row-1',
          changes: { amount: -1550 },
          isParent: false,
        },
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
          isParent: false,
        },
      ],
    });
  });

  it("marks a cleared row pending without un-clearing it: cleared is the user's", () => {
    expect(
      decideSync(upsert(planned({ pending: true }), 'row-1'), [row()]),
    ).toEqual({
      ...nothing,
      updates: [
        {
          canonicalId: 'tx-1',
          id: 'row-1',
          changes: { pending: true },
          isParent: false,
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

  it('holds when the server ties the transaction to a different budget row', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 }), 'row-old'), [row()]),
    ).toEqual({
      ...nothing,
      held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'mapping-conflict' }],
    });
  });

  it('follows a row the user moved to another account instead of adding it again', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 }), 'row-1'), [
        row({ account: 'savings' }),
      ]),
    ).toEqual({
      ...nothing,
      updates: [
        {
          canonicalId: 'tx-1',
          id: 'row-1',
          changes: { amount: -1550 },
          isParent: false,
        },
      ],
    });
  });

  it('links a row imported before the account was unmapped and mapped again, instead of adding a copy', () => {
    // Mapped again to savings; the row imported earlier is still in checking.
    expect(
      decideSync(upsert(planned({ account: 'savings' })), [row()]),
    ).toEqual({
      ...nothing,
      acknowledgements: [{ canonicalId: 'tx-1', id: 'row-1' }],
    });
  });

  it('holds an amount change on a row the user split', () => {
    expect(
      decideSync(upsert(planned({ amount: -1550 }), 'row-1'), [
        row({ is_parent: true }),
      ]),
    ).toEqual({
      ...nothing,
      held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'split' }],
    });
  });

  it('posts a split row in place when only its pending status changes', () => {
    expect(
      decideSync(upsert(planned(), 'row-1'), [
        row({ is_parent: true, pending: true, cleared: false }),
      ]),
    ).toEqual({
      ...nothing,
      updates: [
        {
          canonicalId: 'tx-1',
          id: 'row-1',
          changes: { pending: false, cleared: true },
          isParent: true,
        },
      ],
    });
  });

  it.each([
    {
      name: 'deletes the acknowledged row, then acknowledges the removal',
      plan: removal('row-1'),
      rows: [row()],
      expected: {
        deletes: [{ canonicalId: 'tx-1', id: 'row-1' }],
        acknowledgedDeletions: ['tx-1'],
      },
    },
    {
      name: 'finds a row written before an interrupted sync by its import ID',
      plan: removal(null),
      rows: [row()],
      expected: {
        deletes: [{ canonicalId: 'tx-1', id: 'row-1' }],
        acknowledgedDeletions: ['tx-1'],
      },
    },
    {
      name: 'only acknowledges a row that is already deleted',
      plan: removal('row-1'),
      rows: [row({ tombstone: true })],
      expected: { acknowledgedDeletions: ['tx-1'] },
    },
    {
      name: 'holds the removal of a row another device wrote that this budget has not received',
      plan: removal('row-from-another-device'),
      rows: [],
      expected: {
        held: [
          {
            canonicalId: 'tx-1',
            id: 'row-from-another-device',
            reason: 'missing-row',
          },
        ],
      },
    },
    {
      name: 'only acknowledges a removal that was never written',
      plan: removal(null),
      rows: [],
      expected: { acknowledgedDeletions: ['tx-1'] },
    },
    {
      name: 'holds, without acknowledging, the removal of a row in a closed account',
      plan: removal('row-1'),
      rows: [row({ account: 'closed-account' })],
      expected: {
        held: [
          { canonicalId: 'tx-1', id: 'row-1', reason: 'account-unavailable' },
        ],
      },
    },
    {
      name: 'holds the removal when another live row carries the import ID',
      plan: removal('row-1'),
      rows: [row(), row({ id: 'row-2' })],
      expected: {
        held: [{ canonicalId: 'tx-1', id: null, reason: 'duplicate-rows' }],
      },
    },
    {
      name: 'holds the removal when the acknowledged row is deleted but another live row carries the import ID',
      plan: removal('row-1'),
      rows: [row({ tombstone: true }), row({ id: 'row-2' })],
      expected: {
        held: [{ canonicalId: 'tx-1', id: null, reason: 'duplicate-rows' }],
      },
    },
    {
      name: 'never deletes a locked row',
      plan: removal('row-1'),
      rows: [row({ reconciled: true })],
      expected: {
        held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'locked' }],
      },
    },
    {
      name: 'does not guess between two rows with the import ID',
      plan: removal(null),
      rows: [row(), row({ id: 'row-2' })],
      expected: {
        held: [{ canonicalId: 'tx-1', id: null, reason: 'duplicate-rows' }],
      },
    },
    {
      name: 'deletes a row that arrives after its removal was acknowledged, without acknowledging again',
      plan: removal(null, true),
      rows: [row()],
      expected: { deletes: [{ canonicalId: 'tx-1', id: 'row-1' }] },
    },
    {
      name: 'does nothing for an acknowledged removal whose row is deleted',
      plan: removal('row-1', true),
      rows: [row({ tombstone: true })],
      expected: {},
    },
    {
      name: 'does nothing for an acknowledged removal whose row this budget never had',
      plan: removal('row-from-another-device', true),
      rows: [],
      expected: {},
    },
    {
      name: 'still never deletes a locked row after the removal was acknowledged',
      plan: removal('row-1', true),
      rows: [row({ reconciled: true })],
      expected: {
        held: [{ canonicalId: 'tx-1', id: 'row-1', reason: 'locked' }],
      },
    },
  ])('removal: $name', ({ plan, rows, expected }) => {
    expect(decideSync(plan, rows)).toEqual({ ...nothing, ...expected });
  });
});
