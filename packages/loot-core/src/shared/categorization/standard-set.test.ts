import type { CategoryGroupEntity } from '#types/models';

import {
  countPlan,
  movableCategories,
  planStandardSet,
  STANDARD_SET,
  suggestChoice,
} from './standard-set';

type Own = Record<string, string[]>;

/** Each category's ID is its name. `Income` is the income group. */
function budget(own: Own): CategoryGroupEntity[] {
  return Object.entries(own).map(([name, categories]) => ({
    id: `group-${name}`,
    name,
    is_income: name === 'Income',
    categories: categories.map(category => ({
      id: category,
      name: category,
      group: `group-${name}`,
      is_income: name === 'Income',
    })),
  }));
}
const starter = budget({
  'Usual Expenses': ['Food', 'General', 'Bills', 'Bills (Flexible)'],
  'Investments and Savings': ['Savings'],
  Income: ['Income', 'Starting Balances'],
});
const entry = (plan: ReturnType<typeof planStandardSet>, key: string) =>
  plan.groups.flatMap(g => g.entries).find(e => e.category.key === key);

describe('the standard set', () => {
  it('names each category once, and no name means two of them', () => {
    for (const isIncome of [true, false]) {
      const all = STANDARD_SET.filter(g => g.isIncome === isIncome).flatMap(
        g => g.categories,
      );
      const names = all.flatMap(c => [c.name.toLowerCase(), ...c.also]);
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    }
    const keys = STANDARD_SET.flatMap(g => g.categories.map(c => c.key));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('suggests where each category goes by its name, and leaves the rest', () => {
    expect(suggestChoice(starter).moves).toEqual({
      Food: 'groceries',
      General: 'other',
      Bills: 'utilities',
      Savings: 'savings',
      Income: 'paycheck',
    });
    // Opening balances are found by this name.
    expect(movableCategories(starter).map(c => c.id)).not.toContain(
      'Starting Balances',
    );
  });

  it('lets one category become the standard one, and others join it', () => {
    const own = budget({ Mine: ['Coffee', 'Eating out', 'Bars', 'Odd'] });
    const plan = planStandardSet(own, suggestChoice(own));
    expect(entry(plan, 'eating-out')).toMatchObject({
      existingId: 'Eating out',
      joining: ['Coffee', 'Bars'],
    });
    expect(entry(plan, 'groceries')).toMatchObject({ existingId: null });
    // Something of theirs is still in it.
    expect(plan.emptiedGroups).toEqual([]);
    expect(countPlan(own, plan)).toMatchObject({ renamed: 1, joined: 2 });
  });

  it('keeps spending and income apart when a name fits both', () => {
    const own = budget({ Mine: ['Interest'], Income: ['Misc'] });
    expect(suggestChoice(own).moves).toEqual({
      Interest: 'fees',
      Misc: 'other-income',
    });
  });

  it('changes nothing the second time', () => {
    const own = budget(
      Object.fromEntries(
        STANDARD_SET.map(g => [g.name, g.categories.map(c => c.name)]),
      ),
    );
    const plan = planStandardSet(own, suggestChoice(own));
    expect(countPlan(own, plan)).toEqual({
      added: 0,
      renamed: 0,
      moved: 0,
      joined: 0,
    });
    expect(plan.emptiedGroups).toEqual([]);
  });

  it('does not offer again what was left out', () => {
    const own = budget(
      Object.fromEntries(
        STANDARD_SET.map(g => [
          g.name,
          g.categories.map(c => c.name).filter(name => name !== 'Travel'),
        ]),
      ),
    );
    expect(suggestChoice(own).included).not.toContain('travel');
    expect(suggestChoice(starter).included).toContain('travel');
  });

  it('does not add a second one of a name that stays', () => {
    const own = budget({ Mine: ['groceries'] });
    const plan = planStandardSet(own, { included: ['groceries'], moves: {} });
    expect(entry(plan, 'groceries')).toMatchObject({
      existingId: 'groceries',
      isKept: true,
    });
  });

  it.each([
    ['a category that is gone', { gone: 'other' }, 'changed'],
    ['one that was not wanted', { Food: 'travel' }, 'changed'],
    ['spending into income', { Food: 'paycheck' }, 'income'],
  ])('refuses %s', (_name, moves, message) => {
    const included = ['other', 'paycheck'];
    expect(() => planStandardSet(starter, { included, moves })).toThrow(
      message,
    );
  });
});
