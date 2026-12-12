import type { TransferReviewItem } from '@actual-app/core/server/financial-sync/transfers';

import { needsDecision, visibleTransfers } from './transferReviewModel';

function item(
  matchId: string,
  state: TransferReviewItem['state'],
  date: string,
  linkedAt: string | null = null,
): TransferReviewItem {
  const row = (id: string, account: string, amount: number) => ({
    id,
    account,
    date,
    amount,
    description: 'Fixture transfer',
    category: null,
  });
  return {
    entry: {
      matchId,
      revision: 1,
      status: state.kind === 'proposed' ? 'proposed' : 'linked',
      decidedBy: 'automatic',
      signals: [],
      unique: true,
      out: {
        canonicalId: `${matchId}-out`,
        actualTransactionId: null,
        importedId: `big-money:${matchId}-out`,
        account: 'checking',
      },
      in: {
        canonicalId: `${matchId}-in`,
        actualTransactionId: null,
        importedId: `big-money:${matchId}-in`,
        account: 'savings',
      },
      linkedHere: linkedAt !== null,
      linkedAt,
    },
    state,
    out: row(`${matchId}-out`, 'checking', -100),
    in: row(`${matchId}-in`, 'savings', 100),
  };
}

describe('visibleTransfers', () => {
  it('puts decisions first, then held links, then recent automatic links, newest first', () => {
    const items = [
      item('linked', { kind: 'linked' }, '2026-12-10'),
      item(
        'waiting',
        { kind: 'held', reason: 'link-on-its-way' },
        '2026-12-11',
      ),
      item('old-proposal', { kind: 'proposed' }, '2026-12-01'),
      item(
        'categorized',
        { kind: 'held', reason: 'categorized' },
        '2026-12-02',
      ),
      item('one-account', { kind: 'same-account' }, '2026-12-03'),
    ];
    expect(
      visibleTransfers(items, '2026-12-12').map(i => i.entry.matchId),
    ).toEqual([
      'one-account',
      'categorized',
      'old-proposal',
      'waiting',
      'linked',
    ]);
  });

  it('counts the 30 days from when the budget linked it, not from the bank date', () => {
    const items = [
      // Two-year-old history, linked today.
      item('history', { kind: 'linked' }, '2024-12-20', '2026-12-12T09:00:00Z'),
      // Recent rows, linked over a month ago.
      item('stale', { kind: 'linked' }, '2026-12-10', '2026-11-01T09:00:00Z'),
    ];
    expect(
      visibleTransfers(items, '2026-12-12').map(i => i.entry.matchId),
    ).toEqual(['history']);
  });

  it('keeps automatic links 30 days and every other row however old', () => {
    const items = [
      item('recent-link', { kind: 'linked' }, '2026-11-12'),
      item('old-link', { kind: 'linked' }, '2026-11-11'),
      item('old-proposal', { kind: 'proposed' }, '2026-01-01'),
    ];
    expect(
      visibleTransfers(items, '2026-12-12').map(i => i.entry.matchId),
    ).toEqual(['old-proposal', 'recent-link']);
  });
});

describe('needsDecision', () => {
  it.each([
    [{ kind: 'proposed' }, true],
    [{ kind: 'same-account' }, true],
    [{ kind: 'held', reason: 'categorized' }, true],
    [{ kind: 'held', reason: 'link-on-its-way' }, false],
    [{ kind: 'held', reason: 'reconciled' }, false],
    [{ kind: 'linked' }, false],
  ] as const)('is %o → %s', (state, expected) => {
    expect(needsDecision(item('m', state, '2026-12-12'))).toBe(expected);
  });
});
