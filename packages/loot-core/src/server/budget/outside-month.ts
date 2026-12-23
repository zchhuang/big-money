import { v4 as uuidv4 } from 'uuid';

import * as db from '#server/db';
import { SORT_INCREMENT } from '#server/db/sort';
import { withMutatorContext } from '#server/mutators';
import {
  OUTSIDE_MONTH_GROUPS_PREF,
  parseOutsideMonthGroups,
  serializeOutsideMonthGroups,
} from '#shared/outside-month';

export const OUTSIDE_MONTH_GROUP_NAME = 'Outside the month';
export const ONE_OFF_CATEGORY_NAME = 'One-offs';
export const MOVED_CATEGORY_NAME = 'Moved to investments';

type Found = {
  groupId: string | null;
  oneOffCategory: string | null;
  movedCategory: string | null;
};

/** The group outside the month and its two categories, there or to be made. */
export type OutsideMonthPlan = {
  groupId: string;
  oneOffCategory: string;
  movedCategory: string;
  found: Found;
  /** The ids the pref has now. */
  groupIds: ReadonlySet<string>;
};

/** A synced pref's value; undefined when it was never set. */
export async function readPref(id: string): Promise<string | undefined> {
  const row = await db.first<Pick<db.DbPreference, 'value'>>(
    'SELECT value FROM preferences WHERE id = ?',
    [id],
  );
  return row?.value ?? undefined;
}

async function findCategoryIn(
  groupId: string,
  name: string,
): Promise<string | null> {
  const row = await db.first<Pick<db.DbCategory, 'id'>>(
    'SELECT id FROM categories WHERE cat_group = ? AND UPPER(name) = ? AND tombstone = 0 LIMIT 1',
    [groupId, name.toUpperCase()],
  );
  return row?.id ?? null;
}

/**
 * The group outside the month the pref names, or failing that one already
 * named so (it cannot be made twice), with what it has of its two categories.
 */
async function findOutside(groupIds: ReadonlySet<string>): Promise<Found> {
  const groups = await db.all<Pick<db.DbCategoryGroup, 'id' | 'name'>>(
    'SELECT id, name FROM category_groups WHERE tombstone = 0 ORDER BY sort_order, id',
  );
  const group =
    groups.find(({ id }) => groupIds.has(id)) ??
    groups.find(
      ({ name }) =>
        name.toUpperCase() === OUTSIDE_MONTH_GROUP_NAME.toUpperCase(),
    );
  if (!group) {
    return { groupId: null, oneOffCategory: null, movedCategory: null };
  }
  return {
    groupId: group.id,
    oneOffCategory: await findCategoryIn(group.id, ONE_OFF_CATEGORY_NAME),
    movedCategory: await findCategoryIn(group.id, MOVED_CATEGORY_NAME),
  };
}

/**
 * Undo takes a new row away by marking it deleted, which the preferences
 * table cannot be. So a pref about to be written for the first time gets
 * its empty value first, off the undo stack: Undo then brings back "none".
 */
export async function seedPref(id: string, empty: string): Promise<void> {
  if (await db.first('SELECT id FROM preferences WHERE id = ?', [id])) return;
  await withMutatorContext({ undoListening: false }, () =>
    db.update('preferences', { id, value: empty }),
  );
}

/**
 * Finds what there is of the group outside the month, and names what is to be
 * made. Read it before the batch that `makeOutsideMonth` writes in.
 */
export async function planOutsideMonth(): Promise<OutsideMonthPlan> {
  const groupIds = parseOutsideMonthGroups(
    await readPref(OUTSIDE_MONTH_GROUPS_PREF),
  );
  const found = await findOutside(groupIds);
  await seedPref(OUTSIDE_MONTH_GROUPS_PREF, serializeOutsideMonthGroups([]));
  return {
    groupId: found.groupId ?? uuidv4(),
    oneOffCategory: found.oneOffCategory ?? uuidv4(),
    movedCategory: found.movedCategory ?? uuidv4(),
    found,
    groupIds,
  };
}

/** Makes what is missing of the plan, and names the group in the pref. */
export async function makeOutsideMonth({
  groupId,
  oneOffCategory,
  movedCategory,
  found,
  groupIds,
}: OutsideMonthPlan): Promise<void> {
  if (found.groupId == null) {
    await db.insertWithUUID('category_groups', {
      id: groupId,
      name: OUTSIDE_MONTH_GROUP_NAME,
      is_income: 0,
      hidden: 0,
      sort_order:
        ((
          await db.first<Pick<db.DbCategoryGroup, 'sort_order'>>(
            'SELECT sort_order FROM category_groups WHERE tombstone = 0 ORDER BY sort_order DESC, id DESC LIMIT 1',
          )
        )?.sort_order ?? 0) + SORT_INCREMENT,
    });
  }
  const missing = [
    [found.oneOffCategory, oneOffCategory, ONE_OFF_CATEGORY_NAME],
    [found.movedCategory, movedCategory, MOVED_CATEGORY_NAME],
  ] as const;
  const last = await db.first<Pick<db.DbCategory, 'sort_order'>>(
    'SELECT sort_order FROM categories WHERE cat_group = ? AND tombstone = 0 ORDER BY sort_order DESC, id DESC LIMIT 1',
    [groupId],
  );
  let sortOrder = last?.sort_order ?? 0;
  for (const [existing, id, name] of missing) {
    if (existing != null) continue;
    sortOrder += SORT_INCREMENT;
    await db.insertWithUUID('categories', {
      id,
      name,
      cat_group: groupId,
      is_income: 0,
      hidden: 0,
      sort_order: sortOrder,
    });
    await db.insert('category_mapping', { id, transferId: id });
  }

  await db.update('preferences', {
    id: OUTSIDE_MONTH_GROUPS_PREF,
    value: serializeOutsideMonthGroups([...groupIds, groupId]),
  });
}
