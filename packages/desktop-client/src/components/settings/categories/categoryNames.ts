import type {
  CategoryEntity,
  CategoryGroupEntity,
} from '@actual-app/core/types/models';

// The same comparison the budget makes when it saves one.
function isTaken(
  others: readonly { id: string; name: string }[],
  name: string,
  ownId?: string,
) {
  return others.some(
    other =>
      other.id !== ownId && other.name.toUpperCase() === name.toUpperCase(),
  );
}

/** Whether another category of the group has the name, in view or hidden. */
export function isCategoryNameTaken(
  group: CategoryGroupEntity,
  name: string,
  ownId?: CategoryEntity['id'],
) {
  return isTaken(group.categories ?? [], name, ownId);
}

export function isGroupNameTaken(
  groups: readonly CategoryGroupEntity[],
  name: string,
  ownId?: CategoryGroupEntity['id'],
) {
  return isTaken(groups, name, ownId);
}
