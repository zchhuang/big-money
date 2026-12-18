import { useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgPencil1 } from '@actual-app/components/icons/v2';
import { Input } from '@actual-app/components/input';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { cleanCategoryName } from '@actual-app/core/shared/categorization/new-category';

import type { NewCategoryGroup } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

type NewCategoryRowProps = {
  group: NewCategoryGroup;
  isBusy: boolean;
  isNarrow: boolean;
  onAdd: (group: NewCategoryGroup, name: string) => void;
  onDecline: (group: NewCategoryGroup) => void;
};

/** How many payees are named before the rest are counted. */
const NAMED = 3;

/** One category to add, whose name can be changed first. */
export function NewCategoryRow({
  group,
  isBusy,
  isNarrow,
  onAdd,
  onDecline,
}: NewCategoryRowProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const [draft, setDraft] = useState(group.name);
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const size = isTouch ? 'large' : 'small';
  // Nothing typed means the name it came with.
  const name = cleanCategoryName(draft) || group.name;

  // The field goes away; the keyboard stays on this row. At once, so that it
  // is not taken back from what is pressed next.
  useLayoutEffect(() => {
    if (wasEditing.current && !isEditing) editButton.current?.focus();
    wasEditing.current = isEditing;
  }, [isEditing]);

  function payees() {
    const all = [
      ...new Set(group.items.map(item => item.merchant || t('No payee'))),
    ];
    const named = all.slice(0, NAMED).join(', ');
    const more = all.length - NAMED;
    return more > 0
      ? t('{{payees}} and {{count}} more', {
          payees: named,
          count: more,
          interpolation: { escapeValue: false },
        })
      : named;
  }

  function finish(text: string) {
    setDraft(text);
    setIsEditing(false);
  }

  return (
    <View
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
        {isEditing ? (
          <Input
            autoFocus
            size={size}
            value={draft}
            disabled={isBusy}
            aria-label={t('Name for {{category}}', {
              category: group.name,
              interpolation: { escapeValue: false },
            })}
            onFocus={event => event.currentTarget.select()}
            onChangeValue={setDraft}
            onEnter={() => finish(name)}
            onEscape={() => finish(group.name)}
            style={{ maxWidth: 280 }}
          />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={{ color: theme.tableText }}>{name}</Text>
            <Button
              ref={editButton}
              variant="bare"
              size={size}
              isDisabled={isBusy}
              onPress={() => setIsEditing(true)}
              aria-label={t('Change the name {{category}}', {
                category: name,
                interpolation: { escapeValue: false },
              })}
            >
              <SvgPencil1
                style={{ width: 11, height: 11, color: theme.pageTextSubdued }}
              />
            </Button>
          </View>
        )}
        <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
          {group.items.length === 1
            ? t('1 transaction')
            : t('{{count}} transactions', { count: group.items.length })}
          {' · '}
          {payees()}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 4, flexShrink: 0 }}>
        <Button
          variant="normal"
          size={size}
          isDisabled={isBusy}
          onPress={() => onAdd(group, name)}
          aria-label={t('Add {{category}}', {
            category: name,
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
  );
}
