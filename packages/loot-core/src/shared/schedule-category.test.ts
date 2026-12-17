import { describe, expect, it } from 'vitest';

import type { RuleActionEntity } from '#types/models';

import { getScheduleCategory } from './schedule-category';
import type { ScheduleTransaction } from './schedule-month';

const known = new Set(['power', 'water', 'gym']);

function payment(
  date: string,
  category: string | null,
  schedule = 'bill',
): ScheduleTransaction {
  return {
    id: `${date}/${category}`,
    schedule,
    account: 'checking',
    date,
    amount: -100,
    category,
  };
}

function setCategory(value: string): RuleActionEntity {
  return { op: 'set', field: 'category', value, type: 'id' };
}

function read(actions: RuleActionEntity[], payments: ScheduleTransaction[]) {
  return getScheduleCategory(
    { id: 'bill', _actions: actions },
    payments,
    known,
  );
}

describe('getScheduleCategory', () => {
  it('goes by the rule before the last payment', () => {
    expect(read([setCategory('gym')], [payment('2026-11-01', 'power')])).toBe(
      'gym',
    );
  });

  it('goes by the last payment when the rule names none that is left', () => {
    expect(
      read(
        [setCategory('deleted')],
        [
          payment('2026-11-01', 'water'),
          payment('2026-10-01', 'power'),
          payment('2026-12-01', null),
          payment('2026-12-02', 'gym', 'other'),
        ],
      ),
    ).toBe('water');
  });

  it('says none for a payment split between several, or never made', () => {
    expect(
      read([], [payment('2026-11-01', 'water'), payment('2026-11-01', 'gym')]),
    ).toBeNull();
    expect(read([], [])).toBeNull();
  });
});
