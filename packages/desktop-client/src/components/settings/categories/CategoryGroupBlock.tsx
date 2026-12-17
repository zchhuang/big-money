import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgAdd } from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';

import { EditableName } from '#components/common/EditableName';
import { NameInput } from '#components/common/NameInput';

import { CategoryRow } from './CategoryRow';
import { RowMenuButton } from './RowMenuButton';
import type { CategoryEdits } from './useCategoryEdits';

type CategoryGroupBlockProps = {
  group: CategoryGroupEntity;
  groups: CategoryGroupEntity[];
  edits: CategoryEdits;
  /** A category is being typed into this group. */
  isAdding: boolean;
  onAddingChange: (isAdding: boolean) => void;
};

/** A group, what can be done with it, and its categories. */
export function CategoryGroupBlock({
  group,
  groups,
  edits,
  isAdding,
  onAddingChange,
}: CategoryGroupBlockProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const categories = group.categories ?? [];
  // Income stays income, and so does spending.
  const otherGroups = groups.filter(
    other => other.id !== group.id && !!other.is_income === !!group.is_income,
  );
  const named = { name: group.name, interpolation: { escapeValue: false } };

  return (
    <View
      role="group"
      aria-label={group.name}
      style={{ padding: `${spacing.sm}px ${spacing.lg}px`, gap: spacing.xxs }}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
      >
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.xs,
            minWidth: 0,
            color: group.hidden ? theme.settingsCardTextSubdued : undefined,
          }}
        >
          <EditableName
            name={group.name}
            onSave={name => edits.renameGroup(group, name)}
            style={{ color: 'inherit', fontWeight: 600 }}
          />
          <Text
            style={{
              ...styles.tnum,
              flexShrink: 0,
              fontSize: 12,
              color: theme.settingsCardTextSubdued,
            }}
          >
            {group.hidden
              ? t('{{count}}, hidden', { count: categories.length })
              : categories.length}
          </Text>
        </View>
        <Button
          variant="bare"
          aria-label={t('Add a category to {{name}}', named)}
          onPress={() => onAddingChange(true)}
          style={{
            flexShrink: 0,
            gap: 5,
            minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
          }}
        >
          <SvgAdd width={9} height={9} />
          <Trans>Add</Trans>
        </Button>
        {/* A budget has one income group, which it cannot do without. */}
        {group.is_income ? (
          <View
            style={{ width: isNarrowWidth ? styles.mobileMinHeight : 25 }}
          />
        ) : (
          <RowMenuButton
            label={t('More for {{name}}', named)}
            items={[
              {
                name: 'visibility',
                text: group.hidden ? t('Show') : t('Hide'),
              },
              { name: 'delete', text: t('Delete group') },
            ]}
            onSelect={item => {
              if (item === 'delete') edits.deleteGroup(group);
              else edits.setGroupHidden(group, !group.hidden);
            }}
          />
        )}
      </View>
      {isAdding && (
        <View style={{ paddingLeft: spacing.md, paddingBottom: spacing.xs }}>
          <NameInput
            label={t('New category in {{name}}', named)}
            placeholder={t('Category name')}
            onSave={name => edits.addCategory(group, name)}
            onClose={() => onAddingChange(false)}
            isRepeated
          />
        </View>
      )}
      <View role="list" aria-label={t('Categories in {{name}}', named)}>
        {categories.map(category => (
          <CategoryRow
            key={category.id}
            category={category}
            group={group}
            otherGroups={otherGroups}
            edits={edits}
          />
        ))}
      </View>
      {categories.length === 0 && !isAdding && (
        <Text
          style={{
            fontSize: 12,
            color: theme.settingsCardTextSubdued,
            paddingLeft: spacing.md,
          }}
        >
          <Trans>No categories yet</Trans>
        </Text>
      )}
    </View>
  );
}
