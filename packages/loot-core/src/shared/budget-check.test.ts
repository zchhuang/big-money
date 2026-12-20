import { describe, expect, it } from 'vitest';

import { buildBudgetCheck, getSuggestions } from './budget-check';
import type { GridCategory, GridFlag, YearGrid } from './budget-year-grid';

function category(
  id: string,
  flags: GridFlag[],
  { budget = 10000, usual = 10000, lastThree = 10000 } = {},
): GridCategory {
  return {
    id,
    name: id,
    months: [],
    budget,
    flags,
    stats: { usual, lastThree, overCount: 0, counted: 12, trend: 0 },
  };
}

function grid(...categories: GridCategory[]): YearGrid {
  return {
    months: [],
    groups: [{ id: 'g', name: 'Group', months: [], categories }],
  };
}

describe('buildBudgetCheck', () => {
  it('lists each budget under what is wrong with it, with a budget to set', () => {
    const check = buildBudgetCheck(
      grid(
        category('shop', ['over'], { budget: 25000, usual: 32812 }),
        category('eat', ['rising'], { budget: 30000, lastThree: 35050 }),
        category('bus', ['unused'], { budget: 9000, usual: 4500 }),
        category('trip', ['lumpy'], { budget: 40000, usual: 0 }),
        category('food', []),
      ),
    );
    expect(
      check.sections.map(({ kind, rows }) => [
        kind,
        rows.map(row => [row.id, row.groupName, row.suggested]),
      ]),
    ).toEqual([
      ['over', [['shop', 'Group', 37000]]],
      // From the last three months, not the usual one.
      ['rising', [['eat', 'Group', 39000]]],
      ['unused', [['bus', 'Group', 5000]]],
      // A monthly budget is not the answer.
      ['lumpy', [['trip', 'Group', null]]],
    ]);
    expect(check.judged).toBe(5);
    expect(check.fine).toBe(1);
  });

  it('lists a category once, under the first of its flags', () => {
    const check = buildBudgetCheck(
      grid(category('shop', ['rising', 'unused'], { usual: 1000 })),
    );
    expect(check.sections.map(section => section.kind)).toEqual(['rising']);
  });

  it('leaves out categories too new to judge', () => {
    const check = buildBudgetCheck(
      grid({
        ...category('new', ['over']),
        stats: { ...category('x', []).stats, usual: null },
      }),
    );
    expect(check).toEqual({ sections: [], judged: 0, fine: 0 });
  });

  it('counts a budget that is the suggestion already as fine', () => {
    const check = buildBudgetCheck(
      grid(category('eat', ['rising'], { budget: 11000, lastThree: 10000 })),
    );
    expect(check.sections).toEqual([]);
    expect(check.fine).toBe(1);
    expect(getSuggestions(check)).toEqual([]);
  });

  it('gathers every budget to set', () => {
    const check = buildBudgetCheck(
      grid(
        category('shop', ['over'], { usual: 20000 }),
        category('trip', ['lumpy']),
      ),
    );
    expect(getSuggestions(check)).toEqual([
      { category: 'shop', amount: 22000 },
    ]);
  });
});
