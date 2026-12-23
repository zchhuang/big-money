import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import { describe, expect, it } from 'vitest';

import { pickRecent } from './pickRecent';

function account(id: string, patch: Partial<WealthAccount>): WealthAccount {
  return {
    id,
    name: id,
    closed: false,
    class: 'cash',
    isLinked: true,
    balance: 100,
    disagreement: null,
    isPartial: false,
    hasHistory: true,
    openedOn: null,
    knownFrom: null,
    continuedBy: null,
    endedOn: null,
    maybeSameAs: [],
    lastChangedOn: null,
    wholeMoves: [],
    days: [],
    ...patch,
  };
}

const row = (id: string, accountId: string, date: string, start = false) => ({
  id,
  date,
  amount: -10,
  payee: null,
  notes: null,
  account: accountId,
  start,
});

describe('pickRecent', () => {
  it('lists only rows the totals count', () => {
    const accounts = [
      account('counted', {}),
      account('unread', { balance: null }),
      account('read', { hasHistory: false, knownFrom: '2026-12-01' }),
      account('old', { endedOn: '2026-12-05' }),
    ];
    const rows = [
      row('yes', 'counted', '2026-12-06'),
      row('no balance', 'unread', '2026-12-06'),
      row('bank figure only', 'read', '2026-12-06'),
      row('before the handover', 'old', '2026-12-04'),
      row('after the handover', 'old', '2026-12-05'),
      row('gone', 'deleted', '2026-12-06'),
    ];
    expect(pickRecent(rows, accounts).map(({ id }) => id)).toEqual([
      'yes',
      'before the handover',
    ]);
  });

  it('leaves out the starting balance, not a later row marked as one', () => {
    const mortgage = account('mortgage', {
      days: [
        { account: 'mortgage', date: '2026-11-01', amount: -10, opening: -10 },
        { account: 'mortgage', date: '2026-12-01', amount: -10, opening: 0 },
      ],
    });
    const rows = [
      row('start', 'mortgage', '2026-11-01', true),
      row('later', 'mortgage', '2026-12-01', true),
    ];
    expect(pickRecent(rows, [mortgage]).map(({ id }) => id)).toEqual(['later']);
  });
});
