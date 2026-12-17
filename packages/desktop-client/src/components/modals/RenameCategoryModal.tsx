import { Trans, useTranslation } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Modal, ModalCloseButton, ModalHeader } from '#components/common/Modal';
import { NameInput } from '#components/common/NameInput';
import { useCategoryEdits } from '#components/settings/categories/useCategoryEdits';
import { useCategories } from '#hooks/useCategories';
import type { Modal as ModalType } from '#modals/modalsSlice';

type RenameCategoryModalProps = Extract<
  ModalType,
  { name: 'rename-category' }
>['options'];

/** A category just made from a menu, to correct its name. */
export function RenameCategoryModal({ id }: RenameCategoryModalProps) {
  const { t } = useTranslation();
  const { data: { grouped: groups } = { grouped: [] } } = useCategories();
  const edits = useCategoryEdits(groups);
  const group = groups.find(g => g.categories?.some(c => c.id === id));
  const category = group?.categories?.find(c => c.id === id);

  return (
    <Modal name="rename-category" containerProps={{ style: { width: 360 } }}>
      {({ state }) => (
        <>
          <ModalHeader
            title={t('Rename category')}
            rightContent={<ModalCloseButton onPress={() => state.close()} />}
          />
          {group && category ? (
            <View style={{ flexDirection: 'row' }}>
              <NameInput
                label={t('Category name')}
                defaultName={category.name}
                onSave={name => edits.renameCategory(group, category, name)}
                onClose={() => state.close()}
              />
            </View>
          ) : (
            <Text style={{ color: theme.pageTextSubdued }}>
              <Trans>This category is no longer in the budget.</Trans>
            </Text>
          )}
        </>
      )}
    </Modal>
  );
}
