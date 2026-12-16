import type { TransactionEntity } from '@actual-app/core/types/models';

import { expectedSummary } from './expectedSummary';
import { registerRows } from './registerRows';

function transaction(
  id: string,
  date: string,
  fields: Partial<TransactionEntity> = {},
): TransactionEntity {
  return { id, date, account: 'one', amount: -100, ...fields };
}

const ids = (
  transactions: TransactionEntity[],
  options: { hasDayHeadings?: boolean; hasExpected?: boolean } = {},
) =>
  registerRows({
    transactions,
    hasDayHeadings: true,
    hasExpected: false,
    ...options,
  }).map(row => row.id);

describe('registerRows', () => {
  it('puts one heading over each day', () => {
    expect(
      ids([
        transaction('a', '2026-12-15'),
        transaction('b', '2026-12-15'),
        transaction('c', '2026-12-13'),
      ]),
    ).toEqual(['day/2026-12-15', 'a', 'b', 'day/2026-12-13', 'c', 'end']);
  });

  it('keeps expected payments above the days, with no heading of their own', () => {
    expect(
      ids(
        [
          transaction('preview/rent', '2026-12-18'),
          transaction('a', '2026-12-15'),
        ],
        { hasExpected: true },
      ),
    ).toEqual(['expected', 'preview/rent', 'day/2026-12-15', 'a', 'end']);
  });

  it('gives a day that comes back its own id', () => {
    const rows = ids([
      transaction('a', '2026-12-15'),
      transaction('b', '2026-12-14'),
      transaction('c', '2026-12-15'),
    ]);
    expect(new Set(rows).size).toBe(rows.length);
  });

  it('has no headings when the days are not in order', () => {
    expect(
      ids([transaction('a', '2026-12-15'), transaction('b', '2026-12-13')], {
        hasDayHeadings: false,
      }),
    ).toEqual(['a', 'b', 'end']);
  });

  it('numbers transactions by their place among the transactions', () => {
    const rows = registerRows({
      transactions: [
        transaction('a', '2026-12-15'),
        transaction('b', '2026-12-13'),
      ],
      hasDayHeadings: true,
      hasExpected: false,
    });
    expect(
      rows.flatMap(row => (row.kind === 'transaction' ? row.index : [])),
    ).toEqual([0, 1]);
  });
});

describe('expectedSummary', () => {
  it('counts a split once and adds up its parts, without transfers', () => {
    const summary = expectedSummary(
      [
        transaction('rent', '2026-12-18', { category: 'due', amount: -500 }),
        transaction('late', '2026-12-01', { category: 'missed', amount: -50 }),
        transaction('split', '2026-12-19', { amount: -300, is_parent: true }),
        transaction('part', '2026-12-19', {
          amount: -100,
          is_child: true,
          parent_id: 'split',
        }),
        transaction('saving', '2026-12-19', {
          amount: -200,
          is_child: true,
          parent_id: 'split',
        }),
      ],
      id => id === 'saving',
    );
    expect(summary).toEqual({ count: 3, missed: 1, due: 1, total: -650 });
  });
});
