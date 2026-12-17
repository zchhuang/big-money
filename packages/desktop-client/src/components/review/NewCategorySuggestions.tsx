import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import type { NewCategoryGroup } from './reviewQueueModel';

type NewCategorySuggestionsProps = {
  suggested: NewCategoryGroup[];
  isBusy: boolean;
  isNarrow: boolean;
  onAdd: (group: NewCategoryGroup) => void;
  onDecline: (group: NewCategoryGroup) => void;
};

/** How many payees are named before the rest are counted. */
const NAMED = 3;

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
  const size = isNarrow ? 'large' : 'small';

  function payeesOf({ items }: NewCategoryGroup) {
    const payees = [
      ...new Set(items.map(item => item.merchant || t('No payee'))),
    ];
    const named = payees.slice(0, NAMED).join(', ');
    const more = payees.length - NAMED;
    return more > 0
      ? t('{{payees}} and {{count}} more', {
          payees: named,
          count: more,
          interpolation: { escapeValue: false },
        })
      : named;
  }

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
        <View
          key={group.key}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 12px',
            borderTop: `1px solid ${theme.tableBorder}`,
          }}
        >
          <View style={{ flex: '1 1 200px', minWidth: 0, gap: 2 }}>
            <Text style={{ color: theme.tableText }}>{group.name}</Text>
            <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
              {group.items.length === 1
                ? t('1 transaction')
                : t('{{count}} transactions', { count: group.items.length })}
              {' · '}
              {payeesOf(group)}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 4, flexShrink: 0 }}>
            <Button
              variant="normal"
              size={size}
              isDisabled={isBusy}
              onPress={() => onAdd(group)}
              aria-label={t('Add {{category}}', {
                category: group.name,
                interpolation: { escapeValue: false },
              })}
            >
              <Trans>Add</Trans>
            </Button>
            <Button
              variant="bare"
              size={size}
              isDisabled={isBusy}
              onPress={() => onDecline(group)}
              aria-label={t('Do not suggest {{category}} again', {
                category: group.name,
                interpolation: { escapeValue: false },
              })}
            >
              <Trans>Dismiss</Trans>
            </Button>
          </View>
        </View>
      ))}
    </View>
  );
}
