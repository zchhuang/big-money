import {
  cleanCategoryName,
  findCategoryNamed,
  findMissingStandard,
  groupsForNewCategory,
  isSameName,
} from '@actual-app/core/shared/categorization/new-category';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';

/** The step of the menu that asks for the group of a new category. */
export const CHOOSE_GROUP_STEP = 'choose-group';

const PREFIX = 'new-category:';
const STANDARD = `${PREFIX}standard:`;
const IN_GROUP = `${PREFIX}in-group:`;

/** What a category menu offers besides the categories there are. */
export type CreateItem = {
  id: string;
  name: string;
  nextStep?: string | null;
  isNew?: boolean;
  create:
    | { kind: 'standard'; name: string; groupName: string }
    | { kind: 'named'; name: string }
    | { kind: 'in-group'; groupName: string; isSuggested: boolean }
    | { kind: 'back' }
    /** Cannot be created: a hidden category has the name. */
    | { kind: 'hidden'; name: string };
};

export function isCreateItemId(id: string | null | undefined): id is string {
  return !!id?.startsWith(PREFIX);
}

/** What choosing an item of either step makes. */
export function parseCreateItemId(id: string) {
  if (id.startsWith(STANDARD)) {
    return { standardKey: id.slice(STANDARD.length) };
  }
  if (id.startsWith(IN_GROUP)) {
    return { groupId: id.slice(IN_GROUP.length) };
  }
  return null;
}

/**
 * The offers for a typed name, to go after the categories that match it. None
 * for a blank name or one that a category in view has. A standard category
 * that means the same comes first, so the list of categories stays short.
 */
export function createCategoryItems(
  groups: CategoryGroupEntity[],
  typed: string,
  matches: readonly { id: string }[],
): CreateItem[] {
  const name = cleanCategoryName(typed);
  if (!name || groups.length === 0) {
    return [];
  }

  const used = findCategoryNamed(groups, name);
  if (used) {
    return used.isHidden && !matches.some(m => m.id === used.category.id)
      ? [
          {
            id: `${PREFIX}hidden`,
            name: typed,
            nextStep: null,
            create: { kind: 'hidden', name: used.category.name },
          },
        ]
      : [];
  }

  const standard = findMissingStandard(groups, name).map(
    ({ category, group }): CreateItem => ({
      id: `${STANDARD}${category.key}`,
      name: category.name,
      isNew: true,
      create: {
        kind: 'standard',
        name: category.name,
        groupName: group.name,
      },
    }),
  );
  // The standard one is the typed name itself, not another way to say it.
  const isStandardName = standard.some(item => isSameName(item.name, name));
  if (isStandardName || groupsForNewCategory(groups, name).length === 0) {
    return standard;
  }
  return [
    ...standard,
    {
      id: `${PREFIX}named`,
      name: typed,
      nextStep: CHOOSE_GROUP_STEP,
      create: { kind: 'named', name },
    },
  ];
}

/** The groups to put the new category in, the suggested one first. */
export function newCategoryGroupItems(
  groups: CategoryGroupEntity[],
  typed: string,
): CreateItem[] {
  const name = cleanCategoryName(typed);
  return [
    ...groupsForNewCategory(groups, name).map((group, index): CreateItem => ({
      id: `${IN_GROUP}${group.id}`,
      name,
      isNew: true,
      create: {
        kind: 'in-group',
        groupName: group.name,
        isSuggested: index === 0,
      },
    })),
    {
      id: `${PREFIX}back`,
      name: typed,
      nextStep: null,
      create: { kind: 'back' },
    },
  ];
}
