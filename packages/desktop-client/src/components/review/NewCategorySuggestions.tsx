import { Trans, useTranslation } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { NewCategoryRow } from './NewCategoryRow';
import type { NewCategoryGroup } from './reviewQueueModel';

type NewCategorySuggestionsProps = {
  suggested: NewCategoryGroup[];
  isBusy: boolean;
  isNarrow: boolean;
  onAdd: (group: NewCategoryGroup, name: string) => void;
  onDecline: (group: NewCategoryGroup) => void;
};

/**
 * Categories an AI would use that the person does not have, with what would go
 * in them. Only from the standard set, so the list stays short and stable, and
 * nothing is added without a press.
 */
export function NewCategorySuggestions({
  suggested,
  isBusy,
  isNarrow,
  onAdd,
  onDecline,
}: NewCategorySuggestionsProps) {
  const { t } = useTranslation();
  if (suggested.length === 0) return null;

  return (
    <View
      role="region"
      aria-label={t('New categories suggested by AI')}
      style={{
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View style={{ padding: '10px 12px', gap: 2 }}>
        <Text style={{ color: theme.pageText, fontWeight: 600 }}>
          <Trans>New categories suggested by AI</Trans>
        </Text>
        <Text style={{ fontSize: 13, color: theme.pageTextSubdued }}>
          <Trans>
            None of your categories fits these. Adding one puts them in it.
          </Trans>
        </Text>
      </View>
      {suggested.map(group => (
        <NewCategoryRow
          key={group.key}
          group={group}
          isBusy={isBusy}
          isNarrow={isNarrow}
          onAdd={onAdd}
          onDecline={onDecline}
        />
      ))}
    </View>
  );
}
