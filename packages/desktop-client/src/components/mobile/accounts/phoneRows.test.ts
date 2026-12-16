import type { TransactionEntity } from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import { phoneRows } from './phoneRows';

function transaction(
  id: string,
  more: Partial<TransactionEntity> = {},
): TransactionEntity {
  return { id, account: 'checking', amount: -100, date: '2026-12-01', ...more };
}

const parts = [
  transaction('part-1', { is_child: true, parent_id: 'split' }),
  transaction('part-2', { is_child: true, parent_id: 'split' }),
];
const split = transaction('split', { is_parent: true });

function ids(rows: TransactionEntity[]) {
  return rows.map(row => row.id);
}

describe('phoneRows', () => {
  it('shows a split as one row, however its parts come', () => {
    expect(ids(phoneRows([transaction('a'), split, ...parts]))).toEqual([
      'a',
      'split',
    ]);
    expect(
      ids(phoneRows([transaction('a'), { ...split, subtransactions: parts }])),
    ).toEqual(['a', 'split']);
  });

  it('shows only the parts that the filters match', () => {
    const rows = phoneRows([
      {
        ...split,
        _unmatched: true,
        subtransactions: [{ ...parts[0], _unmatched: true }, parts[1]],
      },
    ]);
    expect(ids(rows)).toEqual(['part-2']);
  });

  it('keeps a split whole when it matches itself, or all its parts do', () => {
    expect(
      ids(
        phoneRows([
          {
            ...split,
            subtransactions: parts.map(part => ({ ...part, _unmatched: true })),
          },
        ]),
      ),
    ).toEqual(['split']);
    expect(
      ids(phoneRows([{ ...split, _unmatched: true, subtransactions: parts }])),
    ).toEqual(['split']);
  });
});
