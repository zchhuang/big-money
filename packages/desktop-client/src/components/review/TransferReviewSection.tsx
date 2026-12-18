import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { TransferReviewItem } from '@actual-app/core/server/financial-sync/transfers';
import * as monthUtils from '@actual-app/core/shared/months';

import { describeTransferNotice } from './transferMessages';
import { needsDecision, visibleTransfers } from './transferReviewModel';
import { TransferReviewRow } from './TransferReviewRow';
import { useIsTouch } from './useIsTouch';
import { useTransferReview } from './useTransferReview';

type TransferReviewSectionProps = {
  accountName: (id: string) => string;
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
  /** Opens the category picker; calls back with the chosen category. */
  chooseCategory: (onSelect: (id: string) => void, title: string) => void;
  /** Asks before a destructive change. */
  confirm: (message: string, onConfirm: () => void) => void;
};

/**
 * Transfers in the review queue (W2.2 PR 4): money moved between the
 * person's own accounts, as the bank sync matched it. Proposals wait for a
 * decision; links the budget holds back say why; recent automatic links can
 * be undone. Hidden for a budget the financial server does not serve.
 */
export function TransferReviewSection({
  accountName,
  formatDate,
  format,
  isNarrow,
  chooseCategory,
  confirm,
}: TransferReviewSectionProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const review = useTransferReview();
  const items = visibleTransfers(review.items ?? [], monthUtils.currentDay());
  const listRef = useRef<HTMLDivElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  // Where focus goes once a decision is done: the row now at the place of
  // the one acted on (the next one), else the message.
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (review.isBusy || focusAt.current === null) return;
    const index = focusAt.current;
    focusAt.current = null;
    const rows = listRef.current?.querySelectorAll('[role="listitem"]') ?? [];
    const row = rows[Math.min(index, rows.length - 1)];
    (row?.querySelector('button') ?? regionRef.current)?.focus();
  }, [review.isBusy, review.items]);

  // A budget the financial server does not serve has nothing to show.
  if (!review.isAvailable && !review.notice) return null;
  const hasRows = items.length > 0;
  const waiting = items.filter(needsDecision).length;
  const size = isTouch ? 'large' : undefined;

  function acting(item: TransferReviewItem, action: () => Promise<void>) {
    focusAt.current = items.indexOf(item);
    void action();
  }
  function categorizeBoth(item: TransferReviewItem) {
    chooseCategory(
      category =>
        acting(item, () =>
          review.combine(item, { kind: 'categorize', category }),
        ),
      t('Category for both'),
    );
  }
  function deleteBoth(item: TransferReviewItem) {
    confirm(
      t(
        'Delete both transactions? The bank still has them, so they will not come back at the next sync.',
      ),
      () => acting(item, () => review.combine(item, { kind: 'delete' })),
    );
  }

  // One live region, mounted for as long as the section is, so a message
  // is announced even when its decision empties the list.
  const region = (
    <View
      innerRef={regionRef}
      tabIndex={-1}
      role="status"
      aria-live="polite"
      data-region="transfers"
      style={{
        fontSize: 13,
        minHeight: hasRows ? 18 : undefined,
        outline: 'none',
        color:
          review.notice?.kind === 'problem'
            ? theme.errorText
            : theme.pageTextSubdued,
      }}
    >
      {review.notice ? describeTransferNotice(t, review.notice) : ''}
    </View>
  );

  return (
    // Spaced like the review queue below it, with room between the two.
    <View style={{ gap: 8, marginBottom: hasRows ? 18 : 10 }}>
      {hasRows && (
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
              <Trans>Transfers</Trans>
            </Text>
            <Text
              style={{
                ...styles.tnum,
                fontSize: 12,
                color: theme.pageTextSubdued,
              }}
            >
              {waiting === 0
                ? t('Nothing to decide')
                : t('{{count}} need a decision', {
                    count: waiting,
                    defaultValue_one: '{{count}} needs a decision',
                  })}
            </Text>
          </View>
          {review.canUndo && (
            <Button
              variant="normal"
              size={size}
              isDisabled={review.isBusy}
              onPress={() => void review.undo()}
            >
              <Trans>Undo</Trans>
            </Button>
          )}
        </View>
      )}
      {region}
      {hasRows && (
        <View
          innerRef={listRef}
          role="list"
          aria-label={t('Transfers between your accounts')}
          style={{
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            overflow: 'hidden',
            backgroundColor: theme.tableBackground,
          }}
        >
          {items.map(item => (
            <TransferReviewRow
              key={item.entry.matchId}
              item={item}
              accountName={accountName}
              dateText={formatDate(item.in.date)}
              isNarrow={isNarrow}
              isBusy={review.isBusy}
              format={format}
              onLink={() => acting(item, () => review.decide(item, 'link'))}
              onReject={() => acting(item, () => review.decide(item, 'reject'))}
              onCategorizeBoth={() => categorizeBoth(item)}
              onDeleteBoth={() => deleteBoth(item)}
            />
          ))}
        </View>
      )}
    </View>
  );
}
