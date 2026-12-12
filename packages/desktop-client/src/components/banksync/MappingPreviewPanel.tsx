import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  Adoption,
  HistoryPreview,
} from '@actual-app/core/server/financial-sync/history-preview';

import { signedAmount } from '#components/review/reviewQueueModel';
import { useFormat } from '#hooks/useFormat';

import {
  adoptions,
  initialDecisions,
  isUndecided,
  startAfter,
} from './mappingPreviewModel';
import type { Decisions } from './mappingPreviewModel';
import { MappingPreviewOverlap } from './MappingPreviewOverlap';

type MappingPreviewPanelProps = {
  preview: HistoryPreview;
  /** The start date previewed; null for all history. */
  importStartDate: string | null;
  isSaving: boolean;
  onImport: (adopt: Adoption[]) => void;
  /** Previews again from the day after the last overlap. */
  onStartAfter: (date: string) => void;
  onCancel: () => void;
};

/**
 * What a mapping would bring into the budget before anything is written
 * (W2.3): the rows by month, the opening, and each transaction the budget
 * account already has, with what happens to it.
 */
export function MappingPreviewPanel({
  preview,
  importStartDate,
  isSaving,
  onImport,
  onStartAfter,
  onCancel,
}: MappingPreviewPanelProps) {
  const { t, i18n } = useTranslation();
  const formatValue = useFormat();
  const format = (value: number) => formatValue(value, 'financial');
  const { isNarrowWidth } = useResponsive();
  const { summary } = preview;
  // Oldest first, as the person reads a statement.
  const [overlaps] = useState(() =>
    [...preview.overlaps].sort((a, b) =>
      a.transaction.date.localeCompare(b.transaction.date),
    ),
  );
  const [decisions, setDecisions] = useState<Decisions>(() =>
    initialDecisions(overlaps),
  );
  const undecided = isUndecided(overlaps, decisions);
  const after = startAfter(overlaps);
  const monthName = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const figure = {
    ...styles.tnum,
    fontFamily: 'var(--font-family-figure)',
    textAlign: 'right' as const,
    whiteSpace: 'nowrap' as const,
  };
  const label = { fontSize: 12, color: theme.pageTextSubdued };
  const hintId = useId();
  // Focus comes here when the preview opens, so it is read first.
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    region.current?.focus();
  }, []);
  const buttonHeight = isNarrowWidth ? { minHeight: 40 } : {};

  return (
    <View
      ref={region}
      role="region"
      tabIndex={-1}
      aria-label={t('Preview of this import')}
      style={{
        flexBasis: '100%',
        gap: 12,
        padding: 16,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: 600, color: theme.pageText }}>
          <Trans>Before importing</Trans>
        </Text>
        <Text style={label}>
          {importStartDate === null
            ? t('{{count}} transactions from all of its history', {
                count: summary.rows,
              })
            : t('{{count}} transactions from {{date}}', {
                count: summary.rows,
                date: importStartDate,
              })}
          {summary.pending > 0 &&
            ` · ${t('{{count}} pending', { count: summary.pending })}`}
        </Text>
        {summary.opening !== null && (
          <Text style={label}>
            <Trans>Starting balance</Trans>{' '}
            <Text style={{ ...figure, color: theme.pageText }}>
              {signedAmount(summary.opening, format)}
            </Text>
          </Text>
        )}
      </View>

      {preview.bankSync && (
        <Text role="note" style={{ fontSize: 13, color: theme.warningText }}>
          <Trans>
            This budget account uses Actual's own bank sync, which keeps adding
            its own copies of these transactions, so none of them can be kept.
            Turn it off first: open the account, choose Bank sync settings, then
            Unlink account. Then choose this account here again.
          </Trans>
        </Text>
      )}

      {summary.months.length > 0 && (
        <table
          aria-label={t('Transactions by month')}
          style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}
        >
          <thead>
            <tr style={{ ...label, textAlign: 'right' }}>
              <th style={{ textAlign: 'left', fontWeight: 400 }}>
                <Trans>Month</Trans>
              </th>
              <th style={{ fontWeight: 400 }}>
                <Trans>Transactions</Trans>
              </th>
              <th style={{ fontWeight: 400 }}>
                <Trans>In</Trans>
              </th>
              <th style={{ fontWeight: 400 }}>
                <Trans>Out</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.months.map(month => (
              <tr
                key={month.month}
                style={{ borderTop: `1px solid ${theme.tableBorder}` }}
              >
                <td style={{ padding: '4px 0', color: theme.pageText }}>
                  {monthName.format(new Date(`${month.month}-01T00:00:00Z`))}
                </td>
                <td style={{ ...figure, color: theme.pageText }}>
                  {month.rows}
                </td>
                <td style={{ ...figure, color: theme.numberPositive }}>
                  {signedAmount(month.inflow, format)}
                </td>
                <td style={{ ...figure, color: theme.numberNegative }}>
                  {signedAmount(month.outflow, format)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {overlaps.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text
            style={{ fontSize: 13, fontWeight: 600, color: theme.pageText }}
          >
            {t('Already in this budget account: {{count}}', {
              count: overlaps.length,
            })}
          </Text>
          <View role="list" aria-label={t('Already in this budget account')}>
            {overlaps.map((overlap, index) => (
              <MappingPreviewOverlap
                key={overlap.transaction.imported_id}
                overlap={overlap}
                decision={decisions[index]}
                isDisabled={isSaving}
                format={format}
                onDecide={rowId =>
                  setDecisions(previous => ({ ...previous, [index]: rowId }))
                }
              />
            ))}
          </View>
        </View>
      )}
      {summary.rows === 0 && (
        <Text style={label}>
          <Trans>Nothing to import from this date yet.</Trans>
        </Text>
      )}

      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <Button
          variant="primary"
          isDisabled={isSaving || undecided}
          aria-describedby={undecided ? hintId : undefined}
          onPress={() => onImport(adoptions(overlaps, decisions))}
          style={buttonHeight}
        >
          {importStartDate === null
            ? t('Import all history')
            : t('Import from {{date}}', { date: importStartDate })}
        </Button>
        {after !== null && (
          <Button
            variant="normal"
            isDisabled={isSaving}
            onPress={() => onStartAfter(after)}
            style={buttonHeight}
          >
            {t('Start after them ({{date}})', { date: after })}
          </Button>
        )}
        <Button
          variant="bare"
          isDisabled={isSaving}
          onPress={onCancel}
          style={buttonHeight}
        >
          <Trans>Cancel</Trans>
        </Button>
        {undecided && (
          <Text id={hintId} style={{ fontSize: 12, color: theme.brand }}>
            <Trans>
              Choose for each transaction marked "choose", then import.
            </Trans>
          </Text>
        )}
      </View>
    </View>
  );
}
