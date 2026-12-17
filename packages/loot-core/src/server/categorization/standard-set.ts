import { v4 as uuidv4 } from 'uuid';

import { aqlQuery } from '#server/aql';
import * as budget from '#server/budget/base';
import * as db from '#server/db';
import { SORT_INCREMENT } from '#server/db/sort';
import { batchMessages } from '#server/sync';
import {
  cleanCategoryName,
  findCategoryNamed,
} from '#shared/categorization/new-category';
import {
  addableCategories,
  ownStandardCategory,
  planStandardSet,
  standardCategory,
  StandardSetError,
} from '#shared/categorization/standard-set';
import type {
  StandardCategory,
  StandardChoice,
} from '#shared/categorization/standard-set';
import { q } from '#shared/query';
import type { CategoryGroupEntity } from '#types/models';

async function categoryGroups(): Promise<CategoryGroupEntity[]> {
  const { data } = await aqlQuery(q('category_groups').select('*'));
  return data;
}

/** What an AI may suggest adding. */
export async function readAddableCategories(): Promise<StandardCategory[]> {
  return addableCategories(await categoryGroups());
}

/** Adds one standard category, in its own group, and returns its ID. */
export async function addStandardCategory(
  key: string,
): Promise<{ id: string } | { error: string }> {
  const result = await applyStandardSet({ included: [key], moves: {} });
  if ('error' in result) return result;
  const added = ownStandardCategory(await categoryGroups(), key);
  return added && !added.isHidden ? { id: added.id } : { error: 'changed' };
}

/**
 * Adds one standard category under the name the person gave it. A name one of
 * their categories has already means that one, brought back if it was hidden.
 */
export async function addNamedStandardCategory(
  key: string,
  text: string,
): Promise<{ id: string; isExisting?: boolean } | { error: string }> {
  const name = cleanCategoryName(text);
  const standard = standardCategory(key);
  if (!name || !standard) return { error: 'changed' };
  if (name === standard.name) return addStandardCategory(key);
  const used = findCategoryNamed(await categoryGroups(), name);
  if (used) {
    const { id, group } = used.category;
    if (used.isHidden) {
      await batchMessages(async () => {
        await db.update('categories', { id, hidden: 0 });
        await db.update('category_groups', { id: group, hidden: 0 });
      });
    }
    return { id, isExisting: true };
  }
  const added = await addStandardCategory(key);
  if ('id' in added) await db.update('categories', { id: added.id, name });
  return added;
}

export type StandardSetResult = { ok: true } | { error: string };

/**
 * Puts the standard categories in place: each takes over one of the person's
 * categories or is new, and the others meant for it are merged into it, with
 * their transactions, rules and budgeted amounts. One change: all or nothing.
 *
 * Reads do not see what an open batch wrote, so everything is planned first,
 * and the order of groups and categories is set here rather than read back.
 */
export async function applyStandardSet(
  choice: StandardChoice,
): Promise<StandardSetResult> {
  const groups = await categoryGroups();
  let plan;
  try {
    plan = planStandardSet(groups, choice);
  } catch (error) {
    if (error instanceof StandardSetError) return { error: error.message };
    throw error;
  }
  const isIncome = new Map(
    groups.flatMap(g => (g.categories ?? []).map(c => [c.id, !!g.is_income])),
  );
  const lastGroup = await db.first<{ last: number | null }>(
    'SELECT MAX(sort_order) AS last FROM category_groups WHERE tombstone = 0',
  );
  const lastCategory = await db.first<{ last: number | null }>(
    'SELECT MAX(sort_order) AS last FROM categories WHERE tombstone = 0',
  );
  let groupOrder = lastGroup?.last ?? 0;
  let categoryOrder = lastCategory?.last ?? 0;

  await batchMessages(async () => {
    for (const { group, existingId, entries } of plan.groups) {
      let groupId = existingId;
      if (!groupId && entries.some(entry => !entry.isKept)) {
        groupOrder += SORT_INCREMENT;
        groupId = await db.insertCategoryGroup({
          name: group.name,
          is_income: group.isIncome ? 1 : 0,
        });
        await db.update('category_groups', {
          id: groupId,
          sort_order: groupOrder,
        });
      } else if (groupId && entries.some(entry => !entry.isKept)) {
        await db.update('category_groups', { id: groupId, hidden: 0 });
      }
      for (const { category, existingId: ownId, isKept, joining } of entries) {
        let id = ownId;
        if (!isKept && groupId) {
          categoryOrder += SORT_INCREMENT;
          // Under a name of its own first: one that is leaving this group in
          // the same change still has the final one.
          id ??= await db.insertCategory({
            name: uuidv4(),
            cat_group: groupId,
            is_income: group.isIncome ? 1 : 0,
          });
          await db.update('categories', {
            id,
            name: category.name,
            cat_group: groupId,
            hidden: 0,
            sort_order: categoryOrder,
          });
        }
        if (!id || joining.length === 0) continue;
        // Together, because each call adds to the amount it reads. Income has
        // no amounts to move, as when a category is deleted by hand.
        const spending = joining.filter(from => !isIncome.get(from));
        if (spending.length > 0) await budget.doTransfer(spending, id);
        for (const from of joining) await db.deleteCategory({ id: from }, id);
      }
    }
    for (const id of plan.emptiedGroups) {
      await db.delete_('category_groups', id);
    }
  });
  return { ok: true };
}
