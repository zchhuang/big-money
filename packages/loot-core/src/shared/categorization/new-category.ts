import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

import {
  movableCategories,
  plain,
  STANDARD_SET,
  suggestChoice,
} from './standard-set';
import type { StandardCategory, StandardGroup } from './standard-set';

/** The name as it would be saved. Empty when there is nothing to save. */
export function cleanCategoryName(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** Whether two names would read as one category. */
export function isSameName(a: string, b: string) {
  const [left, right] = [plain(a), plain(b)];
  // A name of only symbols, such as an emoji, has no plain form.
  return left || right
    ? left === right
    : cleanCategoryName(a) === cleanCategoryName(b);
}

export type UsedName = { category: CategoryEntity; isHidden: boolean };

/** The category that already has this name, one in view before a hidden one. */
export function findCategoryNamed(
  groups: readonly CategoryGroupEntity[],
  name: string,
): UsedName | undefined {
  const used = groups.flatMap(group =>
    (group.categories ?? [])
      .filter(category => isSameName(category.name, name))
      .map(category => ({
        category,
        isHidden: !!category.hidden || !!group.hidden,
      })),
  );
  return used.find(({ isHidden }) => !isHidden) ?? used[0];
}

export type MissingStandardCategory = {
  category: StandardCategory;
  group: StandardGroup;
};

/**
 * The standard categories the text means that the budget has nothing for, by
 * name, else by a name that means the same. Two at most: some words are both
 * spending and income. Unlike what an AI may suggest, one that was left out
 * counts, because here the person asks for it.
 */
export function findMissingStandard(
  groups: readonly CategoryGroupEntity[],
  text: string,
): MissingStandardCategory[] {
  const name = plain(text);
  if (!name) return [];
  const all = STANDARD_SET.flatMap(group =>
    group.categories.map(category => ({ category, group })),
  );
  const named = all.filter(({ category }) => plain(category.name) === name);
  const meant =
    named.length > 0
      ? named
      : all.filter(({ category }) => category.also.includes(name));
  const taken = new Set(Object.values(suggestChoice(groups).moves));
  const own = movableCategories(groups);
  return meant.filter(
    ({ category }) =>
      !taken.has(category.key) &&
      !own.some(c => isSameName(c.name, category.name)),
  );
}

const NOT_TELLING = new Set(['and', 'the', 'for', 'other', 'misc']);

function words(text: string) {
  return plain(text)
    .split(' ')
    .filter(word => word.length > 2 && !NOT_TELLING.has(word));
}

/**
 * The groups a new category can go in, the likeliest first: one that shares a
 * word with the name, else the one where the standard set keeps that kind of
 * thing, else the first for spending.
 */
export function groupsForNewCategory(
  groups: readonly CategoryGroupEntity[],
  name: string,
): CategoryGroupEntity[] {
  const inView = groups.filter(group => !group.hidden);
  const told = new Set(words(name));
  const shares = (text: string) => words(text).some(word => told.has(word));
  const standard = STANDARD_SET.filter(group =>
    group.categories.some(c => shares([c.name, ...c.also].join(' '))),
  );
  const likeliest =
    inView.find(group => shares(group.name)) ??
    inView.find(group => standard.some(s => isSameName(s.name, group.name))) ??
    inView.find(group => !group.is_income) ??
    inView[0];
  return likeliest
    ? [likeliest, ...inView.filter(group => group !== likeliest)]
    : [];
}
