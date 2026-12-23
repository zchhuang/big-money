import { describe, expect, it } from 'vitest';

import { buildComposition } from './composition';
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
    wholeMoves: [],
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
  ['2026-09-10', 500_00, 500_00],
  ['2026-10-31', 20_00],
  ['2026-12-02', 100_00],
]);
const card = account('card', 'card', [
  ['2026-11-05', -80_00, -80_00],
  ['2026-12-20', -10_00],
]);

describe('buildComposition', () => {
  it('takes each class at the month end, and today for the month under way', () => {
    const { months, step } = buildComposition([checking, card], '6M', TODAY);
    expect(step).toBe(1);
    expect(
      months.map(({ date, values, total, isPartial }) => [
        date,
        values.cash,
        values.card,
        total,
        isPartial,
      ]),
    ).toEqual([
      ['2026-09-30', 500_00, null, 500_00, true],
      ['2026-10-31', 520_00, null, 520_00, true],
      ['2026-11-30', 520_00, -80_00, 440_00, false],
      // The card's row on the 20th is still to come.
      ['2026-12-15', 620_00, -80_00, 540_00, false],
    ]);
  });

  it('adds its classes up to the total in every month', () => {
    const { months } = buildComposition([checking, card], 'All', TODAY);
    for (const { values, total } of months) {
      expect(
        Object.values(values).reduce<number>(
          (sum, value) => sum + (value ?? 0),
          0,
        ),
      ).toBe(total);
    }
  });

  it('leaves out an account whose balance is unknown, never as zero', () => {
    const broker = account('broker', 'investment', [['2026-09-01', 1]], {
      balance: null,
    });
    const { months } = buildComposition([checking, broker], '3M', TODAY);
    expect(months).toHaveLength(3);
    expect(months.every(month => month.values.investment === null)).toBe(true);
    expect(months.at(-1)?.total).toBe(620_00);
    expect(buildComposition([broker], '3M', TODAY).months).toEqual([]);
  });

  it('counts an account without rows as the zero it holds', () => {
    const empty = account('empty', 'other', [], { isLinked: false });
    const linked = account('linked', 'investment', []);
    const { months } = buildComposition([checking, empty, linked], '3M', TODAY);
    expect(months.map(({ values }) => values.other)).toEqual([0, 0, 0]);
    // The bank says zero today; nobody knows what it said before.
    expect(months.map(({ values }) => values.investment)).toEqual([
      null,
      null,
      0,
    ]);
  });

  it("marks a class that holds a later month's balance", () => {
    const loan = account('loan', 'loan', [['2026-10-05', -900_00, -900_00]], {
      hasHistory: false,
    });
    const { months } = buildComposition([checking, loan], '6M', TODAY);
    expect(months.map(({ month, held }) => [month, held])).toEqual([
      ['2026-09', []],
      ['2026-10', ['loan']],
      ['2026-11', ['loan']],
      ['2026-12', []],
    ]);
  });

  it('spaces the months out when the history is long, ending today', () => {
    const old = account('old', 'cash', [['2022-01-10', 1_00]]);
    const quarters = buildComposition([old], 'All', TODAY);
    expect(quarters.step).toBe(3);
    expect(quarters.months.length).toBeLessThanOrEqual(24);
    expect(quarters.months.at(-1)?.date).toBe(TODAY);
    expect(quarters.months.at(-2)?.month).toBe('2026-09');
    expect(buildComposition([old], '1Y', TODAY).months).toHaveLength(12);
  });
});

describe('buildComposition in a month or less', () => {
  it('has a bar a day in a week, and a bar a week in a month', () => {
    const week = buildComposition([checking, card], '1W', TODAY);
    expect(week.unit).toBe('day');
    expect(week.months.map(({ date }) => date)).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
    ]);
    const month = buildComposition([checking, card], '1M', TODAY);
    expect(month.unit).toBe('week');
    expect(month.months.map(({ date, total }) => [date, total])).toEqual([
      ['2026-11-17', 440_00],
      ['2026-11-24', 440_00],
      ['2026-12-01', 440_00],
      ['2026-12-08', 540_00],
      ['2026-12-15', 540_00],
    ]);
  });

  it('marks the days before a market move known by the month only', () => {
    const broker = account('broker', 'investment', [['2026-10-01', 9]], {
      wholeMoves: [{ from: '2026-11-30', to: '2026-12-14' }],
    });
    const { months } = buildComposition([broker], '1W', TODAY);
    expect(months.map(({ waiting }) => waiting.length)).toEqual([
      1, 1, 1, 1, 1, 0, 0,
    ]);
    expect(
      buildComposition([broker], '3M', TODAY).months.every(
        ({ waiting }) => waiting.length === 0,
      ),
    ).toBe(true);
  });
});
