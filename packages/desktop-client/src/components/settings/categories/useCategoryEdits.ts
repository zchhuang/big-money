import { useTranslation } from 'react-i18next';

import type {
  CategoryEntity,
  CategoryGroupEntity,
} from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import {
  categoryQueries,
  useCreateCategoryGroupMutation,
  useCreateCategoryMutation,
  useDeleteCategoryGroupMutation,
  useDeleteCategoryMutation,
  useReorderCategoryMutation,
  useSaveCategoryGroupMutation,
  useSaveCategoryMutation,
} from '#budget';
import { useUndo } from '#hooks/useUndo';

import { isCategoryNameTaken, isGroupNameTaken } from './categoryNames';

/**
 * Every change the category list makes, through the same mutations as Budget.
 * Those that take a name resolve once the list shows it, or with why the name
 * cannot be used.
 */
export function useCategoryEdits(groups: CategoryGroupEntity[]) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { showUndoNotification } = useUndo();
  const createCategory = useCreateCategoryMutation();
  const saveCategory = useSaveCategoryMutation();
  const deleteCategory = useDeleteCategoryMutation();
  const reorderCategory = useReorderCategoryMutation();
  const createGroup = useCreateCategoryGroupMutation();
  const saveGroup = useSaveCategoryGroupMutation();
  const deleteGroup = useDeleteCategoryGroupMutation();

  async function shown() {
    await queryClient.invalidateQueries({ queryKey: categoryQueries.lists() });
  }

  function describeTaken(group: CategoryGroupEntity) {
    return t('{{group}} already has a category with this name.', {
      group: group.name,
      interpolation: { escapeValue: false },
    });
  }

  return {
    async addCategory(group: CategoryGroupEntity, name: string) {
      if (isCategoryNameTaken(group, name)) return describeTaken(group);
      try {
        await createCategory.mutateAsync({
          name,
          groupId: group.id,
          isIncome: !!group.is_income,
          isHidden: false,
        });
        await shown();
        return null;
      } catch {
        return t('It could not be added. Try again.');
      }
    },

    async renameCategory(
      group: CategoryGroupEntity,
      category: CategoryEntity,
      name: string,
    ) {
      if (isCategoryNameTaken(group, name, category.id)) {
        return describeTaken(group);
      }
      try {
        await saveCategory.mutateAsync({ category: { ...category, name } });
        await shown();
        return null;
      } catch {
        return t('The name could not be changed. Try again.');
      }
    },

    moveCategory(category: CategoryEntity, to: CategoryGroupEntity) {
      const isTaken = isCategoryNameTaken(to, category.name, category.id);
      reorderCategory.mutate(
        { id: category.id, groupId: to.id, targetId: null },
        {
          onSuccess: () => {
            // It says itself that the other group has the name.
            if (isTaken) return;
            showUndoNotification({
              message: t('{{name}} is in {{group}} now.', {
                name: category.name,
                group: to.name,
                interpolation: { escapeValue: false },
              }),
            });
          },
        },
      );
    },

    setCategoryHidden(category: CategoryEntity, hidden: boolean) {
      saveCategory.mutate({ category: { ...category, hidden } });
    },

    /** Asks first where its transactions and money go, if it has any. */
    deleteCategory(category: CategoryEntity) {
      deleteCategory.mutate({ id: category.id });
    },

    /** Resolves with the new group's ID, or why it was not made. */
    async addGroup(
      name: string,
    ): Promise<{ id: CategoryGroupEntity['id'] } | { problem: string }> {
      if (isGroupNameTaken(groups, name)) {
        return { problem: t('You already have a group with this name.') };
      }
      try {
        const id = await createGroup.mutateAsync({ name });
        await shown();
        return { id };
      } catch {
        return { problem: t('It could not be added. Try again.') };
      }
    },

    async renameGroup(group: CategoryGroupEntity, name: string) {
      if (isGroupNameTaken(groups, name, group.id)) {
        return t('You already have a group with this name.');
      }
      try {
        await saveGroup.mutateAsync({ group: { ...group, name } });
        await shown();
        return null;
      } catch {
        return t('The name could not be changed. Try again.');
      }
    },

    setGroupHidden(group: CategoryGroupEntity, hidden: boolean) {
      saveGroup.mutate({ group: { ...group, hidden } });
    },

    deleteGroup(group: CategoryGroupEntity) {
      deleteGroup.mutate({ id: group.id });
    },
  };
}

export type CategoryEdits = ReturnType<typeof useCategoryEdits>;
