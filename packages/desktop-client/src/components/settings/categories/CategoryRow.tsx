import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Menu } from '@actual-app/components/menu';
import type { MenuItem } from '@actual-app/components/menu';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type {
  CategoryEntity,
  CategoryGroupEntity,
} from '@actual-app/core/types/models';

import { EditableName } from '#components/common/EditableName';

import { RowMenuButton } from './RowMenuButton';
import type { CategoryEdits } from './useCategoryEdits';

const TO_GROUP = 'to-group:';

type CategoryRowProps = {
  category: CategoryEntity;
  group: CategoryGroupEntity;
  /** The groups it can move to. */
  otherGroups: CategoryGroupEntity[];
  edits: CategoryEdits;
};

export function CategoryRow({
  category,
  group,
  otherGroups,
  edits,
}: CategoryRowProps) {
  const { t } = useTranslation();
  const [isChoosingGroup, setIsChoosingGroup] = useState(false);

  const groupItems: MenuItem[] = [
    { type: Menu.label, name: t('Move to'), text: '' },
    ...otherGroups.map(other => ({
      name: `${TO_GROUP}${other.id}`,
      text: other.hidden
        ? t('{{name}} (hidden)', {
            name: other.name,
            interpolation: { escapeValue: false },
          })
        : other.name,
    })),
  ];
  const actionItems: MenuItem[] = [
    ...(otherGroups.length > 0
      ? [{ name: 'move', text: t('Move to group…') }]
      : []),
    // In a hidden group it stays out of view either way.
    ...(group.hidden
      ? []
      : [
          { name: 'visibility', text: category.hidden ? t('Show') : t('Hide') },
        ]),
    { name: 'delete', text: t('Delete') },
  ];

  function onSelect(item: string) {
    if (item === 'move') {
      setIsChoosingGroup(true);
      return true;
    }
    if (item === 'visibility') {
      edits.setCategoryHidden(category, !category.hidden);
    } else if (item === 'delete') {
      edits.deleteCategory(category);
    } else {
      const to = otherGroups.find(g => `${TO_GROUP}${g.id}` === item);
      if (to) edits.moveCategory(category, to);
    }
    return false;
  }

  return (
    <View
      role="listitem"
      aria-label={category.name}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingLeft: spacing.md,
      }}
    >
      <View
        style={{
          flex: 1,
          minWidth: 0,
          alignItems: 'flex-start',
          color:
            category.hidden || group.hidden
              ? theme.settingsCardTextSubdued
              : undefined,
        }}
      >
        <EditableName
          name={category.name}
          onSave={name => edits.renameCategory(group, category, name)}
          style={{ color: 'inherit' }}
        />
      </View>
      {category.hidden && (
        <Text style={{ fontSize: 12, color: theme.settingsCardTextSubdued }}>
          <Trans>Hidden</Trans>
        </Text>
      )}
      <RowMenuButton
        label={t('More for {{name}}', {
          name: category.name,
          interpolation: { escapeValue: false },
        })}
        items={isChoosingGroup ? groupItems : actionItems}
        onSelect={onSelect}
        onClose={() => setIsChoosingGroup(false)}
      />
    </View>
  );
}
