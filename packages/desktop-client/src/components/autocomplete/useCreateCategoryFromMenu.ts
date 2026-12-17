import { useTranslation } from 'react-i18next';

import { cleanCategoryName } from '@actual-app/core/shared/categorization/new-category';
import { standardCategory } from '@actual-app/core/shared/categorization/standard-set';
import { useQueryClient } from '@tanstack/react-query';

import {
  categoryQueries,
  useAddStandardCategoryMutation,
  useCreateCategoryMutation,
} from '#budget';
import { useCategories } from '#hooks/useCategories';
import { pushModal } from '#modals/modalsSlice';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';

import { parseCreateItemId } from './createCategoryItems';

/**
 * Makes what was chosen in a category menu and gives it back once the app
 * knows the new category, so that its name shows wherever it is used. Null
 * when it could not be made; the person has been told why. The menu fills in
 * the name of a standard one, so it can be corrected right after.
 */
export function useCreateCategoryFromMenu() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const { data: { grouped } = { grouped: [] } } = useCategories();
  const { mutateAsync: createCategory } = useCreateCategoryMutation();
  const { mutateAsync: addStandard } = useAddStandardCategoryMutation();

  return async (
    itemId: string,
    typed: string,
  ): Promise<{ id: string; name: string } | null> => {
    const choice = parseCreateItemId(itemId);
    if (!choice) {
      return null;
    }
    let created;
    try {
      if (choice.standardKey !== undefined) {
        created = {
          id: await addStandard({ key: choice.standardKey }),
          name: standardCategory(choice.standardKey)?.name ?? '',
        };
      } else {
        const group = grouped.find(g => g.id === choice.groupId);
        const name = cleanCategoryName(typed);
        created = {
          id: await createCategory({
            name,
            groupId: choice.groupId,
            isIncome: !!group?.is_income,
            isHidden: false,
          }),
          name,
        };
      }
    } catch {
      return null;
    }
    await queryClient.invalidateQueries({ queryKey: categoryQueries.lists() });
    const { id, name } = created;
    dispatch(
      addNotification({
        notification: {
          type: 'message',
          message: t('Category "{{name}}" added.', {
            name,
            interpolation: { escapeValue: false },
          }),
          timeout: 10000,
          button: {
            title: t('Rename'),
            action: () => {
              dispatch(
                pushModal({
                  modal: { name: 'rename-category', options: { id } },
                }),
              );
            },
          },
        },
      }),
    );
    return created;
  };
}
