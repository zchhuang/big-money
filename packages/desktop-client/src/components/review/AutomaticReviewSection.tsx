import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { format as formatTime, parseISO } from 'date-fns';

import { useLocale } from '#hooks/useLocale';

import { AutomaticReviewRow } from './AutomaticReviewRow';
import { useAutomaticReview } from './useAutomaticReview';

type AutomaticReviewSectionProps = {
  /** Open from the start, when the person came to see it. */
  isOpenAtFirst: boolean;
  accountName: (id: string) => string;
  categoryName: (id: string) => string | null;
  formatDate: (date: string) => string;
  format: (value: number) => string;
  isNarrow: boolean;
  /** After an undo: what it took back is in the queue again. */
  onChanged: () => void;
};

/**
 * What was categorized without anyone seeing it (L044), a bank sync at a time,
 * so that it can be checked and taken back. Folded, as nothing here needs
 * doing. Hidden when there is none.
 */
export function AutomaticReviewSection({
  isOpenAtFirst,
  accountName,
  categoryName,
  formatDate,
  format,
  isNarrow,
  onChanged,
}: AutomaticReviewSectionProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { batches, isBusy, hasFailed, undo } = useAutomaticReview();
  const [isOpen, setIsOpen] = useState(isOpenAtFirst);
  if (batches.length === 0) return null;

  const total = batches.reduce((sum, batch) => sum + batch.items.length, 0);
  const size = isNarrow ? 'large' : 'small';

  async function takeBack(ids: string[]) {
    await undo(ids);
    onChanged();
  }

  return (
    <View
      role="region"
      aria-label={t('Categorized automatically')}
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
            <Trans>Categorized automatically</Trans>
          </Text>
          <Text
            style={{
              ...styles.tnum,
              fontSize: 12,
              color: theme.pageTextSubdued,
            }}
          >
            {t('{{count}} transactions in the last 30 days', {
              count: total,
              defaultValue_one: '{{count}} transaction in the last 30 days',
            })}
          </Text>
        </View>
        <Button
          variant="normal"
          size={size}
          aria-expanded={isOpen}
          onPress={() => setIsOpen(!isOpen)}
        >
          {isOpen ? <Trans>Hide</Trans> : <Trans>Show</Trans>}
        </Button>
      </View>
      {hasFailed && (
        <Text role="alert" style={{ fontSize: 13, color: theme.errorText }}>
          <Trans>That could not be undone. Try again.</Trans>
        </Text>
      )}
      {isOpen &&
        batches.map(batch => (
          <View key={batch.run} style={{ gap: 6 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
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
                {formatTime(parseISO(batch.at), 'PP p', { locale })}
              </Text>
              {batch.items.length > 1 && (
                <Button
                  variant="bare"
                  size={size}
                  isDisabled={isBusy}
                  onPress={() => void takeBack(batch.items.map(i => i.id))}
                >
                  {t('Undo all {{count}}', { count: batch.items.length })}
                </Button>
              )}
            </View>
            <View
              role="list"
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
                  onUndo={() => void takeBack([item.id])}
                />
              ))}
            </View>
          </View>
        ))}
    </View>
  );
}
