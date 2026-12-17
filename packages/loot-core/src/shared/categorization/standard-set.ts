import type { CategoryGroupEntity } from '#types/models';

/** A category of the standard set. `also` are names that mean the same. */
export type StandardCategory = { key: string; name: string; also: string[] };
export type StandardGroup = {
  key: string;
  name: string;
  isIncome: boolean;
  categories: StandardCategory[];
};

function category(key: string, name: string, ...also: string[]) {
  return { key, name, also };
}

/**
 * The starting point for one short, stable list of categories. Once applied
 * they are ordinary categories: renaming one later keeps its history, since
 * everything refers to its ID. The key only names an entry of this list.
 */
export const STANDARD_SET: StandardGroup[] = [
  {
    key: 'home',
    name: 'Home',
    isIncome: false,
    categories: [
      category('housing', 'Housing', 'rent', 'mortgage', 'home', 'house'),
      category(
        'utilities',
        'Utilities',
        ...['bills', 'electric', 'electricity', 'water', 'gas and electric'],
        ...['power', 'trash'],
      ),
      category(
        'phone-internet',
        'Phone & Internet',
        ...['phone', 'internet', 'cell', 'cell phone', 'mobile', 'cable'],
      ),
      category(
        'household',
        'Household',
        ...['home improvement', 'furniture', 'household supplies', 'supplies'],
      ),
    ],
  },
  {
    key: 'food',
    name: 'Food & Drink',
    isIncome: false,
    categories: [
      category('groceries', 'Groceries', 'grocery', 'food', 'supermarket'),
      category(
        'eating-out',
        'Eating Out',
        ...['restaurants', 'restaurant', 'dining', 'dining out', 'takeout'],
        ...['coffee', 'coffee shops', 'fast food', 'bars', 'alcohol'],
      ),
    ],
  },
  {
    key: 'transport',
    name: 'Getting Around',
    isIncome: false,
    categories: [
      category(
        'car',
        'Car & Gas',
        ...['car', 'gas', 'auto', 'fuel', 'parking', 'car payment'],
        ...['car maintenance', 'auto and transport'],
      ),
      category(
        'transit',
        'Transit & Rideshare',
        ...['transit', 'public transit', 'public transportation', 'uber'],
        ...['rideshare', 'taxi', 'transport', 'transportation'],
      ),
    ],
  },
  {
    key: 'living',
    name: 'Living',
    isIncome: false,
    categories: [
      category('shopping', 'Shopping', 'clothing', 'clothes', 'electronics'),
      category(
        'health',
        'Health',
        ...['medical', 'healthcare', 'doctor', 'dental', 'pharmacy'],
        ...['health and fitness', 'fitness', 'gym'],
      ),
      category('personal-care', 'Personal Care', 'haircut', 'beauty'),
      category('entertainment', 'Entertainment', 'fun', 'movies', 'hobbies'),
      category('subscriptions', 'Subscriptions', 'streaming', 'software'),
      category('travel', 'Travel', 'vacation', 'vacations', 'trips', 'hotels'),
      category(
        'kids-pets',
        'Kids & Pets',
        ...['kids', 'children', 'childcare', 'pets', 'pet'],
      ),
      category('education', 'Education', 'school', 'tuition', 'books'),
      category(
        'gifts',
        'Gifts & Donations',
        ...['gifts', 'gift', 'giving', 'donations', 'charity'],
      ),
    ],
  },
  {
    key: 'money',
    name: 'Money',
    isIncome: false,
    categories: [
      category('insurance', 'Insurance', 'car insurance', 'health insurance'),
      category('taxes', 'Taxes', 'tax'),
      category(
        'fees',
        'Fees & Interest',
        ...['fees', 'bank fees', 'interest', 'finance charges'],
      ),
      category(
        'other',
        'Other',
        ...['general', 'misc', 'miscellaneous', 'uncategorized'],
      ),
    ],
  },
  {
    key: 'savings',
    name: 'Savings',
    isIncome: false,
    categories: [
      category(
        'savings',
        'Savings',
        ...['emergency fund', 'investments', 'investing', 'retirement'],
      ),
    ],
  },
  {
    key: 'income',
    name: 'Income',
    isIncome: true,
    categories: [
      category('paycheck', 'Paycheck', 'salary', 'wages', 'payroll', 'income'),
      category(
        'interest-dividends',
        'Interest & Dividends',
        ...['interest', 'dividends', 'interest income'],
      ),
      category(
        'other-income',
        'Other Income',
        ...['misc income', 'misc', 'miscellaneous', 'other', 'general'],
      ),
    ],
  },
];

/** What the person decided. */
export type StandardChoice = {
  /** Keys of the standard categories they want. */
  included: string[];
  /**
   * By ID of one of their categories: the standard category it becomes or
   * joins. One that is missing stays as it is.
   */
  moves: Record<string, string>;
};

/** What applying a choice does, worked out before anything is written. */
export type StandardPlan = {
  groups: {
    group: StandardGroup;
    /** The person's own group of that name, or null for a new one. */
    existingId: string | null;
    entries: {
      category: StandardCategory;
      /** The category that becomes it, or null for a new one. */
      existingId: string | null;
      /** It already had the name and was not moved: it stays in its group. */
      isKept: boolean;
      /** Categories whose history and budget go to it. */
      joining: string[];
    }[];
  }[];
  /** Groups with nothing left in them. */
  emptiedGroups: string[];
};

export class StandardSetError extends Error {}

/** Opening balances are found by this name, so it is never offered. */
const STARTING_BALANCES = 'starting balances';

/** A name without case, punctuation and symbols, to compare by. */
export function plain(name: string) {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export type OwnCategory = {
  id: string;
  name: string;
  isIncome: boolean;
  isHidden: boolean;
  groupId: string;
  groupName: string;
};

/** The person's categories that a standard one can take the place of. */
export function movableCategories(
  groups: readonly CategoryGroupEntity[],
): OwnCategory[] {
  return groups.flatMap(group =>
    (group.categories ?? [])
      .filter(own => plain(own.name) !== STARTING_BALANCES)
      .map(own => ({
        id: own.id,
        name: own.name,
        isIncome: !!group.is_income,
        isHidden: !!own.hidden || !!group.hidden,
        groupId: group.id,
        groupName: group.name,
      })),
  );
}

/**
 * A first answer to look over: every standard category, and each of the
 * person's own where its name says it belongs. Any other stays as it is. Once
 * most of the set is in the budget, one that is not was left out or deleted on
 * purpose, so it is not offered again.
 */
export function suggestChoice(
  groups: readonly CategoryGroupEntity[],
): StandardChoice {
  const moves: Record<string, string> = {};
  const all = movableCategories(groups);
  for (const own of all) {
    const name = plain(own.name);
    const candidates = STANDARD_SET.filter(
      group => group.isIncome === own.isIncome,
    ).flatMap(group => group.categories);
    const match =
      candidates.find(standard => plain(standard.name) === name) ??
      candidates.find(standard => standard.also.includes(name));
    if (match) moves[own.id] = match.key;
  }
  const standard = STANDARD_SET.flatMap(group =>
    group.categories.map(c => ({ ...c, isIncome: group.isIncome })),
  );
  const present = standard.filter(c =>
    all.some(
      own => own.isIncome === c.isIncome && plain(own.name) === plain(c.name),
    ),
  );
  const isInUse = present.length > standard.length / 2;
  const destinations = new Set(Object.values(moves));
  return {
    included: standard
      .filter(c => !isInUse || present.includes(c) || destinations.has(c.key))
      .map(c => c.key),
    moves,
  };
}

/**
 * The standard categories the budget could still add: no category of its own,
 * hidden ones included, has the name or one that means the same, and it was
 * not left out on purpose.
 */
export function addableCategories(
  groups: readonly CategoryGroupEntity[],
): StandardCategory[] {
  const own = new Set(movableCategories(groups).map(c => plain(c.name)));
  const { included, moves } = suggestChoice(groups);
  const taken = new Set(Object.values(moves));
  return STANDARD_SET.flatMap(group => group.categories).filter(
    c =>
      included.includes(c.key) && !taken.has(c.key) && !own.has(plain(c.name)),
  );
}

export function standardCategory(key: string): StandardCategory | undefined {
  return STANDARD_SET.flatMap(group => group.categories).find(
    c => c.key === key,
  );
}

/** The budget's own category of a standard one's name, if it has it. */
export function ownStandardCategory(
  groups: readonly CategoryGroupEntity[],
  key: string,
): OwnCategory | undefined {
  const group = STANDARD_SET.find(g => g.categories.some(c => c.key === key));
  const name = standardCategory(key)?.name;
  return movableCategories(groups).find(
    c =>
      name !== undefined &&
      c.isIncome === group?.isIncome &&
      plain(c.name) === plain(name),
  );
}

/** Throws `StandardSetError` for a choice that cannot be carried out. */
export function planStandardSet(
  groups: readonly CategoryGroupEntity[],
  { included, moves }: StandardChoice,
): StandardPlan {
  const own = movableCategories(groups);
  const byId = new Map(own.map(c => [c.id, c]));
  const wanted = new Set(included);
  const groupOf = new Map(
    STANDARD_SET.flatMap(group => group.categories.map(c => [c.key, group])),
  );
  for (const [id, key] of Object.entries(moves)) {
    const from = byId.get(id);
    const to = groupOf.get(key);
    // It was deleted or the list changed since it was looked over.
    if (!from || !to || !wanted.has(key)) {
      throw new StandardSetError('changed');
    }
    if (from.isIncome !== to.isIncome) throw new StandardSetError('income');
  }

  const leaving = new Set<string>();
  const staying = new Set<string>();
  const planned: StandardPlan['groups'] = [];
  for (const group of STANDARD_SET) {
    const categories = group.categories.filter(c => wanted.has(c.key));
    if (categories.length === 0) continue;
    // A budget has one income group, whatever it is called.
    const existing = groups.find(g =>
      group.isIncome
        ? !!g.is_income
        : !g.is_income && plain(g.name) === plain(group.name),
    );
    const entries = categories.map(standard => {
      const isNamed = (c: OwnCategory) =>
        plain(c.name) === plain(standard.name);
      const moved = own.filter(c => moves[c.id] === standard.key);
      const kept = own.find(
        c => !moves[c.id] && c.isIncome === group.isIncome && isNamed(c),
      );
      // The one that is already it, else the first in use: that one keeps its
      // notes and goals.
      const becomes =
        kept ??
        moved.find(c => isNamed(c) && !c.isHidden) ??
        moved.find(c => !c.isHidden) ??
        moved[0];
      for (const c of moved) {
        if (c.groupId !== existing?.id || c !== becomes) leaving.add(c.id);
      }
      if (becomes && !kept && existing) staying.add(existing.id);
      return {
        category: standard,
        existingId: becomes?.id ?? null,
        isKept: !!kept,
        joining: moved.filter(c => c !== becomes).map(c => c.id),
      };
    });
    if (existing && entries.some(e => !e.isKept)) staying.add(existing.id);
    planned.push({ group, existingId: existing?.id ?? null, entries });
  }

  return {
    groups: planned,
    emptiedGroups: groups
      .filter(
        g =>
          !g.is_income &&
          !staying.has(g.id) &&
          (g.categories ?? []).length > 0 &&
          (g.categories ?? []).every(c => leaving.has(c.id)),
      )
      .map(g => g.id),
  };
}

/** The plan in numbers, for saying what Apply will do. */
export function countPlan(
  groups: readonly CategoryGroupEntity[],
  plan: StandardPlan,
) {
  const own = new Map(movableCategories(groups).map(c => [c.id, c]));
  const entries = plan.groups.flatMap(g => g.entries);
  return {
    added: entries.filter(e => !e.existingId).length,
    renamed: entries.filter(
      e =>
        e.existingId &&
        !e.isKept &&
        own.get(e.existingId)?.name !== e.category.name,
    ).length,
    // Not counting those that also got a new name.
    moved: plan.groups.reduce(
      (sum, g) =>
        sum +
        g.entries.filter(
          e =>
            e.existingId &&
            !e.isKept &&
            own.get(e.existingId)?.name === e.category.name &&
            own.get(e.existingId)?.groupId !== g.existingId,
        ).length,
      0,
    ),
    joined: entries.reduce((sum, e) => sum + e.joining.length, 0),
  };
}
