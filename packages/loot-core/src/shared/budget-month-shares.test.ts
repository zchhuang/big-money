import { expect, it } from 'vitest';

import type { CategoryGroupEntity } from '#types/models';

import { buildMonthShares } from './budget-month-shares';
import { buildOverTime } from './budget-over-time';

const month = '2026-12';

function group(id: string, hidden = false): CategoryGroupEntity {
  return {
    id,
    name: id,
    hidden,
    categories: [{ id: `${id}-1`, name: `${id}-1`, group: id }],
  };
}

/** Each group's one category: spent, budgeted, left. */
function build(
  figures: Record<string, [number, number, number]>,
  hidden: string[] = [],
) {
  const cells: Record<string, number> = {};
  let [spent, budgeted] = [0, 0];
  for (const [id, [out, given, left]] of Object.entries(figures)) {
    cells[`group-sum-amount-${id}`] = cells[`sum-amount-${id}-1`] = -out;
    cells[`group-budget-${id}`] = cells[`budget-${id}-1`] = given;
    cells[`group-leftover-${id}`] = cells[`leftover-${id}-1`] = left;
    spent += out;
    budgeted += given;
  }
  return buildOverTime({
    budgetType: 'envelope',
    groups: Object.keys(figures).map(id => group(id, hidden.includes(id))),
    sheets: [
      {
        month,
        cells: {
          ...cells,
          'total-spent': -spent,
          'total-budgeted': -budgeted,
        },
      },
    ],
    selected: month,
    current: month,
  });
}

it('puts the most spent first, with its part of the whole', () => {
  const { groups, total } = buildMonthShares(
    build({ home: [100, 500, 400], food: [300, 200, -100] }),
    month,
    [],
  );
  expect(groups).toMatchObject([
    { id: 'food', share: 0.75, colorIndex: 1, left: -100, overspentCount: 1 },
    { id: 'home', share: 0.25, colorIndex: 0, left: 400, overspentCount: 0 },
  ]);
  expect(total).toEqual({ spent: 400, budgeted: 700 });
});

it('puts each bill in its category, and says what has none', () => {
  const { groups, unplacedDue } = buildMonthShares(
    build({ home: [100, 500, 400], food: [0, 200, 200] }),
    month,
    [
      { categoryId: 'home-1', amount: -60 },
      { categoryId: 'home-1', amount: -5 },
      { categoryId: 'food-1', amount: null },
      { categoryId: null, amount: -30 },
      { categoryId: 'elsewhere', amount: -7 },
    ],
  );
  expect(groups[0]).toMatchObject({ due: 65, categories: [{ due: 65 }] });
  expect(groups[1].due).toBe(0);
  expect(unplacedDue).toBe(37);
});

it('keeps hidden groups in the total, and gives a refund no part', () => {
  const { groups, hidden } = buildMonthShares(
    build({ home: [300, 0, 0], back: [-50, 0, 0], old: [100, 20, 0] }, ['old']),
    month,
    [],
  );
  expect(groups).toMatchObject([
    { id: 'home', share: 0.75 },
    { id: 'back', share: null },
  ]);
  expect(hidden).toEqual({ spent: 100, budgeted: 20 });
});
