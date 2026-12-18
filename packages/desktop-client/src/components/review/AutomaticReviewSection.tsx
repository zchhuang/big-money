import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { format as formatTime, parseISO } from 'date-fns';

import { useLocale } from '#hooks/useLocale';

import { appliedKindLabel, describeAppliedOutcome } from './appliedMessages';
import { AutomaticReviewRow } from './AutomaticReviewRow';
import { ReviewKeyLegend } from './ReviewKeyLegend';
import { focusAfterRemoval, moveFocus } from './reviewQueueModel';
import { useAutomaticReview } from './useAutomaticReview';
import { useIsTouch } from './useIsTouch';

type AutomaticReviewSectionProps = {
  /** Open from the start, when the person came to see it. */
  isOpenAtFirst: boolean;
  accountName: (id: string) => string;
  categoryName: (id: string) => string | null;
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
  /** Opens the category menu; calls back with the one picked. */
  chooseCategory: (
    onSelect: (id: string) => void,
    title: string,
    onClose?: () => void,
  ) => void;
  /** After a change or an undo: the queue below may hold it now. */
  onChanged: () => void;
};

/**
 * What was categorized without anyone seeing it in the last 30 days: after a
 * bank sync (L044), by Categorize, or by a saved category as it arrived. Each
 * says why, and can be changed, undone or marked right on its own, so the
 * person can check them one at a time. Folded until opened; hidden when empty.
 */
export function AutomaticReviewSection({
  isOpenAtFirst,
  accountName,
  categoryName,
  formatDate,
  format,
  isNarrow,
  chooseCategory,
  onChanged,
}: AutomaticReviewSectionProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const locale = useLocale();
  const { batches, isBusy, outcome, undo, confirm, change } =
    useAutomaticReview();
  const [isOpen, setIsOpen] = useState(isOpenAtFirst);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = batches.flatMap(batch => batch.items);

  // The cursor stays on the list: on the next row when its own leaves.
  const [shown, setShown] = useState(items);
  if (items.map(i => i.id).join(' ') !== shown.map(i => i.id).join(' ')) {
    setShown(items);
    setFocusedId(focusAfterRemoval(shown, items, focusedId));
  }

  useEffect(() => {
    if (focusedId) {
      document
        .getElementById(`applied-row-${focusedId}`)
        ?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [focusedId]);

  if (items.length === 0 && !outcome) return null;

  const size = isTouch ? 'large' : 'small';

  async function act(work: Promise<void>) {
    await work;
    onChanged();
  }

  function changeOne(id: string) {
    const item = items.find(i => i.id === id);
    if (!item) return;
    setFocusedId(id);
    chooseCategory(
      category => {
        // The same category is no change.
        if (category !== item.category) void act(change(id, category));
      },
      item.payee || t('Choose category'),
      // Back to this list, so the next key goes on with it.
      () => {
        if (!isTouch) listRef.current?.focus({ preventScroll: true });
      },
    );
  }

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Keys act on the cursor row only while the list itself has focus.
    if (event.target !== event.currentTarget) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key;
    if (isBusy && ['Enter', 'c', 'a', 'd'].includes(key)) {
      event.preventDefault();
      return;
    }
    const focused = focusedId ?? items[0]?.id ?? null;
    let handled = true;
    if (key === 'ArrowDown' || key === 'j') {
      setFocusedId(moveFocus(items, focusedId, 1));
    } else if (key === 'ArrowUp' || key === 'k') {
      setFocusedId(moveFocus(items, focusedId, -1));
    } else if ((key === 'Enter' || key === 'c') && focused) {
      changeOne(focused);
    } else if (key === 'a' && focused) {
      void act(confirm([focused]));
    } else if (key === 'd' && focused) {
      void act(undo([focused]));
    } else {
      handled = false;
    }
    if (handled) event.preventDefault();
  }

  return (
    <View
      role="region"
      aria-label={t('Categorized for you')}
      style={{ gap: 8, marginBottom: 18 }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: isNarrow ? '12px 0 0' : '4px 0 0',
        }}
      >
        <View style={{ gap: 2 }}>
          <Text
            style={{ fontSize: 15, fontWeight: 600, color: theme.pageText }}
          >
            <Trans>Categorized for you</Trans>
          </Text>
          <Text
            style={{
              ...styles.tnum,
              fontSize: 12,
              color: theme.pageTextSubdued,
            }}
          >
            {items.length === 0
              ? t('All checked')
              : t('{{count}} to check from the last 30 days', {
                  count: items.length,
                  defaultValue_one: '{{count}} to check from the last 30 days',
                })}
          </Text>
        </View>
        {items.length > 0 && (
          <Button
            variant="normal"
            size={size}
            aria-expanded={isOpen}
            onPress={() => setIsOpen(!isOpen)}
          >
            {isOpen ? <Trans>Hide</Trans> : <Trans>Show</Trans>}
          </Button>
        )}
      </View>
      {outcome && (
        <Text
          role={outcome.kind === 'failed' ? 'alert' : 'status'}
          style={{
            fontSize: 13,
            color:
              outcome.kind === 'failed'
                ? theme.errorText
                : theme.pageTextSubdued,
          }}
        >
          {describeAppliedOutcome(t, outcome)}
        </Text>
      )}
      {isOpen && items.length > 0 && (
        <View
          ref={listRef}
          role="listbox"
          aria-label={t('Categories applied for you')}
          aria-activedescendant={
            focusedId ? `applied-row-${focusedId}` : undefined
          }
          tabIndex={0}
          onKeyDown={onListKeyDown}
          onFocus={event => {
            if (event.target === event.currentTarget && !focusedId) {
              setFocusedId(items[0]?.id ?? null);
            }
          }}
          style={{ gap: 12, outline: 'none' }}
        >
          {batches.map(batch => (
            <View
              key={batch.run}
              role="group"
              aria-label={appliedKindLabel(t, batch.kind)}
              style={{ gap: 6 }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <Text
                  style={{
                    ...styles.tnum,
                    fontSize: 12,
                    color: theme.pageTextSubdued,
                  }}
                >
                  {appliedKindLabel(t, batch.kind)} ·{' '}
                  {formatTime(parseISO(batch.at), 'PP p', { locale })}
                </Text>
                {batch.items.length > 1 && (
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    <Button
                      variant="bare"
                      size={size}
                      isDisabled={isBusy}
                      onPress={() =>
                        void act(confirm(batch.items.map(i => i.id)))
                      }
                    >
                      {t('All {{count}} look right', {
                        count: batch.items.length,
                      })}
                    </Button>
                    <Button
                      variant="bare"
                      size={size}
                      isDisabled={isBusy}
                      onPress={() => void act(undo(batch.items.map(i => i.id)))}
                    >
                      {t('Undo all {{count}}', { count: batch.items.length })}
                    </Button>
                  </View>
                )}
              </View>
              <View
                style={{
                  border: `1px solid ${theme.tableBorder}`,
                  borderRadius: 6,
                  overflow: 'hidden',
                  backgroundColor: theme.tableBackground,
                }}
              >
                {batch.items.map(item => (
                  <AutomaticReviewRow
                    key={item.id}
                    item={item}
                    accountName={accountName(item.account)}
                    categoryName={categoryName(item.category)}
                    dateText={formatDate(item.date)}
                    format={format}
                    isNarrow={isNarrow}
                    isBusy={isBusy}
                    isFocused={item.id === focusedId}
                    onFocus={() => setFocusedId(item.id)}
                    onChange={() => changeOne(item.id)}
                    onUndo={() => void act(undo([item.id]))}
                    onConfirm={() => void act(confirm([item.id]))}
                  />
                ))}
              </View>
            </View>
          ))}
          {!isTouch && (
            <ReviewKeyLegend
              keys={[
                ['↑ ↓', t('move')],
                ['⏎', t('change')],
                ['a', t('looks right')],
                ['d', t('undo')],
              ]}
            />
          )}
        </View>
      )}
    </View>
  );
}
