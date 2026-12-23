import type { DayFigures } from '@actual-app/core/server/transactions/figures';
import { describe, expect, it } from 'vitest';

import { changesByMonth } from './valueChangeMonths';

function day(date: string, fields: Partial<DayFigures>): DayFigures {
  return {
    date,
    count: 1,
    out: 0,
    in: 0,
    transfers: 0,
    starting: 0,
    revalued: 0,
    ...fields,
  };
}

describe('changesByMonth', () => {
  it('adds up each month over the accounts, the newest first', () => {
    expect(
      changesByMonth([
        day('2026-11-28', { revalued: -500 }),
        day('2026-12-22', { revalued: 1_200 }),
        day('2026-12-21', { revalued: 300 }),
      ]),
    ).toEqual([
      { month: '2026-12', change: 1_500 },
      { month: '2026-11', change: -500 },
    ]);
  });
});
