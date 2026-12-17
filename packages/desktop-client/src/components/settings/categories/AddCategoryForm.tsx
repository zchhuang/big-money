import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { InitialFocus } from '@actual-app/components/initial-focus';
import { Input } from '@actual-app/components/input';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { groupsForNewCategory } from '@actual-app/core/shared/categorization/new-category';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';

type AddCategoryFormProps = {
  groups: CategoryGroupEntity[];
  /** Resolves with why it was not added, if it was not. */
  onAdd: (group: CategoryGroupEntity, name: string) => Promise<string | null>;
  onClose: () => void;
};

/** A new category: its name, and its group, which the name suggests. */
export function AddCategoryForm({
  groups,
  onAdd,
  onClose,
}: AddCategoryFormProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const groupFieldId = useId();
  const [name, setName] = useState('');
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const group =
    groups.find(g => g.id === chosenId) ??
    groupsForNewCategory(groups, name).at(0) ??
    groups.at(0);
  const touchStyle = {
    minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const typed = name.trim();
    if (!typed || !group || isSaving) return;
    setIsSaving(true);
    const found = await onAdd(group, typed);
    setIsSaving(false);
    setProblem(found);
    if (!found) onClose();
  }

  return (
    <form
      onSubmit={event => void onSubmit(event)}
      onKeyDown={event => {
        if (event.key === 'Escape') onClose();
      }}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: spacing.sm,
      }}
    >
      <InitialFocus>
        <Input
          aria-label={t('Category name')}
          aria-invalid={problem ? true : undefined}
          placeholder={t('Category name')}
          value={name}
          onChangeValue={value => {
            setName(value);
            setProblem(null);
          }}
          style={{ flex: '1 1 180px', minWidth: 0 }}
        />
      </InitialFocus>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          flex: '1 1 200px',
          minWidth: 0,
        }}
      >
        <label
          htmlFor={groupFieldId}
          style={{ fontSize: 12, color: theme.settingsCardTextSubdued }}
        >
          <Trans>Group</Trans>
        </label>
        <Select
          id={groupFieldId}
          value={group?.id ?? ''}
          options={groups.map((g): [string, string] => [g.id, g.name])}
          onChange={id => {
            setChosenId(id);
            setProblem(null);
          }}
          style={{ flex: 1, ...touchStyle }}
        />
      </View>
      <ButtonWithLoading
        type="submit"
        isLoading={isSaving}
        isDisabled={!name.trim()}
        style={touchStyle}
      >
        <Trans>Add</Trans>
      </ButtonWithLoading>
      <Button variant="bare" onPress={onClose} style={touchStyle}>
        <Trans>Cancel</Trans>
      </Button>
      {problem && (
        <Text
          role="alert"
          style={{ flexBasis: '100%', fontSize: 12, color: theme.errorText }}
        >
          {problem}
        </Text>
      )}
    </form>
  );
}
