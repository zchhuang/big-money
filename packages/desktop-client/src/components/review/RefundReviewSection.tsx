import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { RefundReviewItem } from '@actual-app/core/server/financial-sync/refunds';
import * as monthUtils from '@actual-app/core/shared/months';

import { describeRefundNotice } from './refundMessages';
import { needsDecision, visibleRefunds } from './refundReviewModel';
import { RefundReviewRow } from './RefundReviewRow';
import { useIsTouch } from './useIsTouch';
import type { RefundReview } from './useRefundReview';

type RefundReviewSectionProps = {
  /** The page's refund review, shared with "Pays back…" in the queue. */
  review: RefundReview;
  categoryName: (id: string) => string;
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
  /** After a decision or Undo: the inflow's category changed. */
  onChanged: () => void;
  /** The message, for the page to move focus to after a pick. */
  regionRef?: RefObject<HTMLDivElement | null>;
};

/**
 * Refunds and repayments in the review queue (W2.2 slice 2): money back
 * matched to the purchase it pays back, so it nets out in the purchase's
 * category. Proposals wait for a decision; matches the budget holds back
 * say why; recent automatic matches can be undone, as can "Pays back…"
 * picks from the queue. Hidden for a budget the financial server does not
 * serve.
 */
export function RefundReviewSection({
  review,
  categoryName,
  formatDate,
  format,
  isNarrow,
  onChanged,
  regionRef: givenRegionRef,
}: RefundReviewSectionProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const items = visibleRefunds(review.items ?? [], monthUtils.currentDay());
  const listRef = useRef<HTMLDivElement>(null);
  const ownRegionRef = useRef<HTMLDivElement>(null);
  const regionRef = givenRegionRef ?? ownRegionRef;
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
  }, [review.isBusy, review.items, regionRef]);
  // After an Undo: once the last one is gone, its button goes with it, so
  // focus goes to the message.
  const undoing = useRef(false);
  useEffect(() => {
    if (review.isBusy || !undoing.current) return;
    undoing.current = false;
    if (!review.canUndo) regionRef.current?.focus();
  }, [review.isBusy, review.canUndo, regionRef]);

  if (!review.isAvailable && !review.notice) return null;
  const hasRows = items.length > 0;
  // A pick from the queue leaves no row here, but can be undone here.
  const hasHeader = hasRows || review.canUndo;
  const waiting = items.filter(needsDecision).length;
  const size = isTouch ? 'large' : undefined;

  function acting(item: RefundReviewItem, kind: 'link' | 'reject') {
    focusAt.current = items.indexOf(item);
    void review.decide(item, kind).then(onChanged);
  }

  // One live region, mounted for as long as the section is, so a message
  // is announced even when its decision empties the list.
  const region = (
    <View
      innerRef={regionRef}
      tabIndex={-1}
      role="status"
      aria-live="polite"
      data-region="refunds"
      style={{
        fontSize: 13,
        minHeight: hasHeader ? 18 : undefined,
        outline: 'none',
        color:
          review.notice?.kind === 'problem'
            ? theme.errorText
            : theme.pageTextSubdued,
      }}
    >
      {review.notice ? describeRefundNotice(t, review.notice) : ''}
    </View>
  );

  return (
    <View style={{ gap: 8, marginBottom: hasHeader ? 18 : 10 }}>
      {hasHeader && (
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
              <Trans>Refunds and repayments</Trans>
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
              onPress={() => {
                undoing.current = true;
                void review.undo().then(onChanged);
              }}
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
          aria-label={t('Refunds and repayments')}
          style={{
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            overflow: 'hidden',
            backgroundColor: theme.tableBackground,
          }}
        >
          {items.map(item => (
            <RefundReviewRow
              key={item.entry.matchId}
              item={item}
              categoryName={categoryName}
              formatDate={formatDate}
              isNarrow={isNarrow}
              isBusy={review.isBusy}
              format={format}
              onMatch={() => acting(item, 'link')}
              onReject={() => acting(item, 'reject')}
            />
          ))}
        </View>
      )}
    </View>
  );
}
