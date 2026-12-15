import { describe, expect, it } from 'vitest';

import { buildMovement, movementBounds } from './movement';
import type { WealthAccount, WealthClass } from './wealthModel';

const TODAY = '2026-12-15';

function account(
  id: string,
  entry: WealthClass,
  days: Array<[date: string, amount: number, opening?: number]>,
  patch: Partial<WealthAccount> = {},
): WealthAccount {
  return {
    id,
    name: id,
    closed: false,
    class: entry,
    isLinked: true,
    balance: days.reduce((total, [, amount]) => total + amount, 0),
    disagreement: null,
    isPartial: false,
    hasHistory: true,
    openedOn: days.find(([, , opening]) => opening)?.[0] ?? null,
    knownFrom: null,
    continuedBy: null,
    endedOn: null,
    maybeSameAs: [],
    lastChangedOn: days.at(-1)?.[0] ?? null,
    days: days.map(([date, amount, opening = 0]) => ({
      account: id,
      date,
      amount,
      opening,
    })),
    ...patch,
  };
}

const checking = account('checking', 'cash', [
  ['2026-10-10', 1000, 1000],
  ['2026-11-30', 50],
  ['2026-12-01', 300],
  ['2026-12-14', -40],
]);
const card = account('card', 'card', [
  ['2026-10-12', -200, -200],
  ['2026-12-03', -60],
]);
const broker = account('broker', 'investment', [
  ['2026-12-05', 5000, 5000],
  ['2026-12-09', 70],
]);
const loan = account('loan', 'loan', [['2026-10-01', -900, -900]], {
  hasHistory: false,
});
const unread = account('unread', 'cash', [], { balance: null });
const all = [checking, card, broker, loan, unread];

describe('buildMovement', () => {
  it('gets from the start to the end exactly, class by class', () => {
    const result = buildMovement(all, '2026-12', TODAY);
    expect([result.from, result.to]).toEqual(['2026-11-30', TODAY]);
    expect(result.start).toBe(1050 - 200 - 900);
    expect(result.change).toEqual({ value: 260 - 60 + 70, unknown: 2 });
    expect(result.added).toEqual({ value: 5000, names: ['broker'] });
    expect(
      (result.start ?? 0) + (result.change.value ?? 0) + result.added.value,
    ).toBe(result.end);
    expect(result.steps.map(step => [step.class, step.change.value])).toEqual([
      ['cash', 260],
      ['investment', 70],
      ['card', -60],
      ['loan', null],
    ]);
  });

  it('never calls an unknown figure zero', () => {
    const { steps } = buildMovement(all, '2026-12', TODAY);
    const cash = steps[0];
    expect(cash.change.unknown).toBe(1);
    expect(cash.accounts.at(-1)).toMatchObject({
      account: { id: 'unread' },
      start: null,
      change: null,
      end: null,
    });
    // An account added in the month had no start, which is not unknown.
    expect(steps[1].start).toEqual({ value: null, unknown: 0 });
  });

  it('does not know an account before its first bank reading', () => {
    const read = account('read', 'cash', [['2026-12-14', 800, 800]], {
      hasHistory: false,
      knownFrom: '2026-12-14',
    });
    const now = buildMovement([checking, read], '2026-12', TODAY);
    expect(now.steps[0].start).toEqual({ value: 1050, unknown: 1 });
    expect(now.change).toEqual({ value: 260, unknown: 1 });
    expect(now.added).toEqual({ value: 800, names: ['read'] });
    const before = buildMovement([checking, read], '2026-11', TODAY);
    expect(before.steps[0].end).toEqual({ value: 1050, unknown: 1 });
    expect(before.added.value).toBe(0);
  });

  it('ends a past month on its last day, with later rows left out', () => {
    const result = buildMovement(all, '2026-11', TODAY);
    expect([result.from, result.to]).toEqual(['2026-10-31', '2026-11-30']);
    expect(result.change.value).toBe(50);
    expect(result.steps.map(step => step.class)).not.toContain('investment');
    expect(result.end).toBe(buildMovement(all, '2026-12', TODAY).start);
  });

  it('starts the first month from nothing known, not from zero', () => {
    const result = buildMovement(all, '2026-10', TODAY);
    expect(result.start).toBeNull();
    expect(result.change.value).toBe(0);
    expect(result.added.value).toBe(result.end);
  });

  // One bank account, linked again into an account of its own on Dec 5.
  const old = account(
    'old',
    'cash',
    [
      ['2026-10-10', 900, 900],
      ['2026-12-02', 100],
      ['2026-12-05', -1000, -1000],
    ],
    {
      balance: 0,
      continuedBy: { id: 'new', name: 'new' },
      endedOn: '2026-12-05',
    },
  );
  const again = account(
    'new',
    'cash',
    [
      ['2026-12-05', 1200, 1200],
      ['2026-12-08', -30],
    ],
    { openedOn: null },
  );

  it('goes on with one account when the bank account was linked again', () => {
    const result = buildMovement([checking, old, again], '2026-12', TODAY);
    expect(result.added).toEqual({ value: 0, names: [] });
    expect(result.unexplained).toEqual({ value: 200, names: ['new'] });
    expect(result.change).toEqual({ value: 260 + 100 - 30, unknown: 0 });
    expect(result.steps[0].accounts).toHaveLength(2);
    expect(result.steps[0].accounts.at(-1)).toMatchObject({
      account: { id: 'new' },
      start: 900,
      change: 70,
      end: 1170,
    });
    expect((result.start ?? 0) + 330 + 200).toBe(result.end);
  });

  it('explains nothing away when both links start at the same balance', () => {
    const same = account('new', 'cash', [['2026-12-05', 1000, 1000]], {
      openedOn: null,
    });
    const { unexplained } = buildMovement([old, same], '2026-12', TODAY);
    expect(unexplained).toEqual({ value: 0, names: [] });
    const before = buildMovement([old, again], '2026-10', TODAY);
    expect(before.added).toEqual({ value: 900, names: ['new'] });
  });

  it('tells a start nobody knows from one that came later', () => {
    const read = account('read', 'cash', [['2026-12-14', 800, 800]], {
      hasHistory: false,
      knownFrom: '2026-12-14',
    });
    expect(buildMovement([read], '2026-12', TODAY)).toMatchObject({
      start: null,
      isStartUnknown: true,
    });
    expect(buildMovement([broker], '2026-12', TODAY)).toMatchObject({
      start: null,
      isStartUnknown: false,
    });
  });
});

describe('movementBounds', () => {
  it('goes from the first row to this month', () => {
    expect(movementBounds(all, TODAY)).toEqual({
      start: '2026-10',
      end: '2026-12',
    });
    expect(movementBounds([unread], TODAY)).toEqual({
      start: '2026-12',
      end: '2026-12',
    });
  });
});
