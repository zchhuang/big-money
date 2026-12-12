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
  const { t } = useTranslation();
  const review = useTransferReview();
  const items = visibleTransfers(review.items ?? [], monthUtils.currentDay());
  if (!review.isAvailable || items.length === 0) {
    // A decision's message stays readable after the last row leaves.
    return review.notice ? (
      <Text
        role="status"
        style={{ fontSize: 13, color: theme.pageTextSubdued }}
      >
        {describeTransferNotice(t, review.notice)}
      </Text>
    ) : null;
  }
  const waiting = items.filter(needsDecision).length;
  const size = isNarrow ? 'large' : undefined;

  function categorizeBoth(item: TransferReviewItem) {
    chooseCategory(
      category => void review.combine(item, { kind: 'categorize', category }),
      t('Category for both'),
    );
  }
  function deleteBoth(item: TransferReviewItem) {
    confirm(
      t(
        'Delete both transactions? The bank still has them, so they will not come back at the next sync.',
      ),
      () => void review.combine(item, { kind: 'delete' }),
    );
  }

  return (
    // Spaced like the review queue below it, with room between the two.
    <View style={{ gap: 8, marginBottom: 18 }}>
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
              : waiting === 1
                ? t('1 needs a decision')
                : t('{{count}} need a decision', { count: waiting })}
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
      <Text
        role="status"
        aria-live="polite"
        style={{
          fontSize: 13,
          minHeight: 18,
          color:
            review.notice?.kind === 'problem'
              ? theme.errorText
              : theme.pageTextSubdued,
        }}
      >
        {review.notice ? describeTransferNotice(t, review.notice) : ''}
      </Text>
      <View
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
            onLink={() => void review.decide(item, 'link')}
            onReject={() => void review.decide(item, 'reject')}
            onCategorizeBoth={() => categorizeBoth(item)}
            onDeleteBoth={() => deleteBoth(item)}
          />
        ))}
      </View>
    </View>
  );
}
