import type { CategoryGroupEntity } from '#types/models';

import {
  findCategoryNamed,
  findMissingStandard,
  groupsForNewCategory,
} from './new-category';

function group(
  name: string,
  categories: string[],
  options: Partial<CategoryGroupEntity> = {},
): CategoryGroupEntity {
  const id = `g-${name}`;
  return {
    id,
    name,
    ...options,
    categories: categories.map(category => ({
      id: `c-${category.replace(/\*$/, '')}`,
      name: category.replace(/\*$/, ''),
      group: id,
      hidden: category.endsWith('*'),
      is_income: options.is_income,
    })),
  };
}

const groups = [
  group('Usual Expenses', ['Food', 'Gym*']),
  group('Bills', ['Power']),
  group('Old', ['Boat'], { hidden: true }),
  group('Income', ['Salary'], { is_income: true }),
];

const standardKeys = (text: string, own = groups) =>
  findMissingStandard(own, text).map(({ category }) => category.key);

describe('findCategoryNamed', () => {
  it('finds a name whatever its case, spacing and symbols', () => {
    expect(findCategoryNamed(groups, '  fOOd ')).toMatchObject({
      category: { id: 'c-Food' },
      isHidden: false,
    });
    expect(
      findCategoryNamed([group('G', ['Car & Gas'])], 'car and gas')?.category
        .id,
    ).toBe('c-Car & Gas');
    expect(findCategoryNamed(groups, 'Foods')).toBeUndefined();
  });

  it('says when it is hidden, by itself or with its group', () => {
    expect(findCategoryNamed(groups, 'gym')?.isHidden).toBe(true);
    expect(findCategoryNamed(groups, 'boat')?.isHidden).toBe(true);
    // One in view comes first.
    const both = [group('A', ['Gym*']), group('B', ['Gym'])];
    expect(findCategoryNamed(both, 'gym')?.isHidden).toBe(false);
  });

  it('tells names of only symbols apart', () => {
    const symbols = [group('G', ['🐶'])];
    expect(findCategoryNamed(symbols, '🐶')?.category.id).toBe('c-🐶');
    expect(findCategoryNamed(symbols, '🐱')).toBeUndefined();
  });
});

describe('findMissingStandard', () => {
  it('finds one by its name or by one that means the same', () => {
    expect(standardKeys('travel')).toEqual(['travel']);
    expect(standardKeys('Vacation')).toEqual(['travel']);
    expect(standardKeys('gas')).toEqual(['car']);
    expect(standardKeys('gasoline station')).toEqual([]);
    expect(standardKeys('')).toEqual([]);
  });

  it('gives both when a word is spending and income', () => {
    expect(standardKeys('interest')).toEqual(['fees', 'interest-dividends']);
  });

  it('leaves out one the budget has, hidden or under another name', () => {
    // Food is Groceries, Salary is Paycheck.
    expect(standardKeys('groceries')).toEqual([]);
    expect(standardKeys('wages')).toEqual([]);
    expect(standardKeys('vacation', [group('G', ['Travel*'])])).toEqual([]);
  });
});

describe('groupsForNewCategory', () => {
  const first = (name: string, own = groups) =>
    groupsForNewCategory(own, name)[0]?.name;

  it('starts with the likeliest group and keeps the rest in order', () => {
    expect(groupsForNewCategory(groups, 'Dog walker').map(g => g.name)).toEqual(
      ['Usual Expenses', 'Bills', 'Income'],
    );
    expect(first('Side income')).toBe('Income');
    expect(first('Medical bills')).toBe('Bills');
  });

  it('uses the standard group for a kind of thing the set knows', () => {
    const own = [group('Home', []), group('Food & Drink', [])];
    expect(first('Office coffee', own)).toBe('Food & Drink');
  });

  it('never offers a hidden group', () => {
    expect(first('Old', [group('Old', [], { hidden: true })])).toBeUndefined();
  });
});
