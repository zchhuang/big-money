import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

import { NameInput } from '#components/common/NameInput';
import { SettingsGroup } from '#components/settings/SettingsGroup';
import { useCategories } from '#hooks/useCategories';

import { AddCategoryForm } from './AddCategoryForm';
import { CategoryGroupBlock } from './CategoryGroupBlock';
import { useCategoryEdits } from './useCategoryEdits';

/** What is being added: with the form on top, or into one group. */
type Adding =
  | { kind: 'category' }
  | { kind: 'group' }
  | { kind: 'in-group'; groupId: string };

/** The person's own categories, by group, to add to, change and delete. */
export function CategoryManager() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { data, isPlaceholderData: isLoading } = useCategories();
  const groups = data?.grouped ?? [];
  const edits = useCategoryEdits(groups);
  const [adding, setAdding] = useState<Adding | null>(null);

  if (isLoading) return null;

  const buttonStyle = {
    minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
  };

  return (
    <SettingsGroup
      title={t('Your categories')}
      description={t(
        'Press a name to change it. Transactions, budgets and rules follow.',
      )}
    >
      <View style={{ padding: `${spacing.md}px ${spacing.lg}px` }}>
        {adding?.kind === 'category' ? (
          <AddCategoryForm
            groups={groups}
            onAdd={(group, name) => edits.addCategory(group, name)}
            onClose={() => setAdding(null)}
          />
        ) : adding?.kind === 'group' ? (
          <NameInput
            label={t('New group name')}
            placeholder={t('Group name')}
            onSave={async name => {
              const result = await edits.addGroup(name);
              if ('problem' in result) return result.problem;
              // A group is made to put categories in.
              setAdding({ kind: 'in-group', groupId: result.id });
              return null;
            }}
            onClose={() =>
              setAdding(now => (now?.kind === 'group' ? null : now))
            }
          />
        ) : (
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              style={buttonStyle}
              onPress={() => setAdding({ kind: 'category' })}
            >
              <Trans>Add category</Trans>
            </Button>
            <Button
              style={buttonStyle}
              onPress={() => setAdding({ kind: 'group' })}
            >
              <Trans>Add group</Trans>
            </Button>
          </View>
        )}
      </View>
      {groups.map(group => (
        <CategoryGroupBlock
          key={group.id}
          group={group}
          groups={groups}
          edits={edits}
          isAdding={adding?.kind === 'in-group' && adding.groupId === group.id}
          onAddingChange={isAdding =>
            setAdding(now => {
              if (isAdding) return { kind: 'in-group', groupId: group.id };
              // Another one may have been opened while this one was saving.
              return now?.kind === 'in-group' && now.groupId === group.id
                ? null
                : now;
            })
          }
        />
      ))}
    </SettingsGroup>
  );
}
