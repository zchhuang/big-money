import { q } from '@actual-app/core/shared/query';
import type { TransactionEntity } from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import {
  listedRows,
  valuationsCondition,
  withoutValuations,
} from './valuations';

const asked = [valuationsCondition(((key: string) => key) as never)];

function row(id: string, fields: Partial<TransactionEntity> = {}) {
  return {
    id,
    account: 'brokerage',
    amount: 100,
    date: '2026-12-22',
    ...fields,
  } satisfies TransactionEntity;
}
const value = row('value', {
  imported_id: 'big-money:valuation:invented-1:2026-12',
});
const payment = row('payment', { imported_id: 'big-money:plaid:invented-2' });
const typed = row('typed');

describe('market value changes in a list of transactions', () => {
  it('are left out, and nothing else is', () => {
    expect(listedRows([value, payment, typed], [])).toEqual([payment, typed]);
  });

  it('are listed when the filters ask for them', () => {
    expect(listedRows([value, typed], asked)).toEqual([value, typed]);
    const query = q('transactions');
    expect(withoutValuations(query, asked)).toBe(query);
    expect(withoutValuations(query, [])).not.toBe(query);
  });

  it('stay when the user split them, so no part is left without its whole', () => {
    const split = { ...value, is_parent: true };
    expect(listedRows([split], [])).toEqual([split]);
  });
});
