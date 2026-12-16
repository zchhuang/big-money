import type { RuleConditionEntity } from '@actual-app/core/types/models';

import {
  amountPresets,
  datePresets,
  isBlank,
  presetOf,
  splitConditions,
} from './quickConditions';

const food: RuleConditionEntity = {
  field: 'category',
  op: 'is',
  value: 'food',
};
const fun: RuleConditionEntity = { field: 'category', op: 'is', value: 'fun' };
const noted: RuleConditionEntity = {
  field: 'notes',
  op: 'contains',
  value: 'x',
};

describe('splitConditions', () => {
  it('gives each button the first filter of its field and lists the rest', () => {
    expect(splitConditions([noted, food, fun], 'and')).toEqual({
      quick: { category: food },
      listed: [noted, fun],
    });
  });

  it('lists every filter when any one is enough', () => {
    expect(splitConditions([food, noted], 'or')).toEqual({
      quick: {},
      listed: [food, noted],
    });
    expect(splitConditions([food], 'or').quick).toEqual({ category: food });
  });

  it('lists filters with a name of their own', () => {
    const named = { ...food, customName: 'Selected transactions' };
    expect(splitConditions([named], 'and').listed).toEqual([named]);
  });
});

describe('presets', () => {
  const presets = datePresets('2027-01-05');

  it('covers the periods around a new year', () => {
    expect(
      presets.map(({ name, condition }) => [name, condition.value]),
    ).toEqual([
      ['this-month', '2027-01'],
      ['last-month', '2026-12'],
      ['last-30-days', '2026-12-07'],
      ['this-year', '2027'],
      ['last-year', '2026'],
    ]);
  });

  it('knows a preset however the filter was made', () => {
    expect(
      presetOf(
        {
          field: 'date',
          op: 'is',
          value: '2026-12',
          options: { month: true },
        },
        presets,
      ),
    ).toBe('last-month');
    expect(
      presetOf({ field: 'date', op: 'is', value: '2026-12-07' }, presets),
    ).toBeNull();
    // Without a direction it is neither money in nor money out.
    expect(
      presetOf({ field: 'amount', op: 'gt', value: 0 }, amountPresets),
    ).toBeNull();
  });
});

it('treats a filter without a value as blank, but not zero', () => {
  expect(isBlank({ field: 'category', op: 'oneOf', value: [] })).toBe(true);
  expect(isBlank({ field: 'amount', op: 'is', value: 0 })).toBe(false);
});
