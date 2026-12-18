import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ReviewSplitLine } from '@actual-app/core/server/categorization/app';

import { FinancialText } from '#components/FinancialText';

import { planSplit, signedAmount } from './reviewQueueModel';
import type { SplitLineDraft } from './reviewQueueModel';
import { useIsTouch } from './useIsTouch';

type ReviewSplitEditorProps = {
  total: number;
  isNarrow: boolean;
  isBusy: boolean;
  format: (value: number) => string;
  parse: (text: string) => number | null;
  categoryName: (id: string) => string;
  onChooseCategory: (onSelect: (id: string) => void) => void;
  onSplit: (lines: ReviewSplitLine[]) => void;
  onCancel: () => void;
};

/**
 * Splits one transaction into categorized parts, inline under its row.
 * Amounts are typed without a sign; one blank part takes the rest.
 */
export function ReviewSplitEditor({
  total,
  isNarrow,
  isBusy,
  format,
  parse,
  categoryName,
  onChooseCategory,
  onSplit,
  onCancel,
}: ReviewSplitEditorProps) {
  const isTouch = useIsTouch(isNarrow);
  const { t } = useTranslation();
  const [lines, setLines] = useState<SplitLineDraft[]>([
    { amount: '', category: null },
    { amount: '', category: null },
  ]);
  const plan = planSplit(total, lines, parse);
  const size = isTouch ? 'large' : 'small';

  function update(index: number, change: Partial<SplitLineDraft>) {
    setLines(current =>
      current.map((line, i) => (i === index ? { ...line, ...change } : line)),
    );
  }

  function submit() {
    if (!plan.isValid) return;
    onSplit(
      lines.map((line, index) => ({
        amount: plan.amounts[index] ?? 0,
        category: line.category ?? '',
      })),
    );
  }

  return (
    <View
      role="group"
      aria-label={t('Split into parts')}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        // Keys typed here belong to the editor, not the queue.
        event.stopPropagation();
        if (event.key === 'Escape') onCancel();
      }}
      style={{
        margin: isNarrow ? '0 10px 10px 44px' : '0 12px 10px 132px',
        padding: 12,
        gap: 8,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.pageBackground,
      }}
    >
      {lines.map((line, index) => (
        <View
          key={index}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <Input
            size={isTouch ? 'extra-large' : undefined}
            autoFocus={index === 0}
            inputMode="decimal"
            aria-label={t('Amount of part {{number}}', { number: index + 1 })}
            placeholder={
              plan.fillIndex === index && plan.amounts[index] !== null
                ? format(Math.abs(plan.amounts[index] ?? 0))
                : t('Amount')
            }
            value={line.amount}
            onChangeValue={amount => update(index, { amount })}
            onEnter={submit}
            style={{ ...styles.tnum, width: isNarrow ? 110 : 120 }}
          />
          <Button
            variant="normal"
            size={size}
            isDisabled={isBusy}
            onPress={() =>
              onChooseCategory(category => update(index, { category }))
            }
            style={{ flex: 1, minWidth: 0, justifyContent: 'flex-start' }}
          >
            <TextOneLine
              style={{
                color: line.category ? theme.tableText : theme.tableTextSubdued,
              }}
            >
              {line.category ? (
                categoryName(line.category)
              ) : (
                <Trans>Choose category</Trans>
              )}
            </TextOneLine>
          </Button>
          {lines.length > 2 && (
            <Button
              variant="bare"
              size={size}
              aria-label={t('Remove part {{number}}', { number: index + 1 })}
              onPress={() =>
                setLines(current => current.filter((_, i) => i !== index))
              }
            >
              <Trans>Remove</Trans>
            </Button>
          )}
        </View>
      ))}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <Button
          variant="bare"
          size={size}
          onPress={() =>
            setLines(current => [...current, { amount: '', category: null }])
          }
        >
          <Trans>Add part</Trans>
        </Button>
        <Text style={{ fontSize: 12, color: theme.tableTextSubdued }}>
          <Trans>Left to place</Trans>{' '}
          <FinancialText
            style={{
              color:
                plan.remaining === 0 ? theme.tableTextSubdued : theme.errorText,
            }}
          >
            {signedAmount(plan.remaining, format)}
          </FinancialText>
        </Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Button variant="bare" size={size} onPress={onCancel}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            variant="normal"
            size={size}
            isDisabled={!plan.isValid || isBusy}
            onPress={submit}
          >
            <Trans>Split</Trans>
          </Button>
        </View>
      </View>
    </View>
  );
}
