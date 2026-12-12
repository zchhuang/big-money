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
  afterImport,
  initialDecisions,
  isUndecided,
  startAfter,
} from './mappingPreviewModel';
import type { Decisions } from './mappingPreviewModel';
import { MappingPreviewOverlap } from './MappingPreviewOverlap';

type MappingPreviewPanelProps = {
  preview: HistoryPreview;
  /** The budget account previewed; null for a new one. */
  accountId: string | null;
  /** Other bank accounts that already fill the target account. */
  sharedWith: readonly string[];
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
  accountId,
  sharedWith,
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
  // The opening is written only when nothing of the user's own stays;
  // otherwise the account keeps its own, and the screen shows the balances.
  const imported = afterImport(preview, overlaps, decisions);
  const { bank } = preview.balances;
  const showsOpening =
    !imported.ownRemains && !preview.openingWaits && summary.opening !== null;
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
        {preview.already.map(already => (
          <Text key={already.account ?? 'elsewhere'} style={label}>
            {already.account !== null && already.account === accountId
              ? t('{{count}} already in this account', {
                  count: already.rows,
                })
              : already.name !== null
                ? t(
                    '{{count}} transactions stay in {{account}}, where they are.',
                    {
                      count: already.rows,
                      account: already.name,
                    },
                  )
                : t(
                    '{{count}} transactions are already in this budget on another device.',
                    { count: already.rows },
                  )}
          </Text>
        ))}
        {showsOpening && summary.opening !== null && (
          <Text style={label}>
            <Trans>Starting balance</Trans>{' '}
            <Text style={{ ...figure, color: theme.pageText }}>
              {signedAmount(summary.opening, format)}
            </Text>
          </Text>
        )}
        {showsOpening && preview.openingHeld && (
          <Text style={label}>
            <Trans>
              The Starting Balance already here is reconciled or split, so the
              sync leaves it at its amount.
            </Trans>
          </Text>
        )}
        {showsOpening && sharedWith.length > 0 && !preview.openingHere && (
          <Text style={label}>
            <Trans>
              This account is also filled from{' '}
              {{ names: sharedWith.join(', ') }}. If another device imported
              those transactions, the Starting Balance waits until this device
              has them.
            </Trans>
          </Text>
        )}
        {imported.ownRemains &&
          sharedWith.length > 0 &&
          summary.opening !== null &&
          !preview.openingHere &&
          !preview.openingWaits && (
            <Text style={label}>
              <Trans>
                This account is also filled from{' '}
                {{ names: sharedWith.join(', ') }}. If their bank transactions
                take the place of every transaction of yours here, the sync adds
                a Starting Balance too.
              </Trans>
            </Text>
          )}
        {preview.balances.amountsChanged > 0 && (
          <Text style={label}>
            {t(
              "{{count}} transactions already linked here change to the bank's amounts when it syncs.",
              {
                count: preview.balances.amountsChanged,
                defaultValue_one:
                  "{{count}} transaction already linked here changes to the bank's amounts when it syncs.",
              },
            )}
          </Text>
        )}
        {preview.openingWaits && !imported.ownRemains && (
          <Text style={label}>
            <Trans>
              The Starting Balance waits until this device has the transactions
              another device imported.
            </Trans>
          </Text>
        )}
      </View>

      {/* A held opening stays at its own amount, so the account can end
          off the bank: the figures say by how much. */}
      {(!showsOpening || preview.openingHeld) && bank !== null && (
        <View style={{ gap: 4 }}>
          <View
            role="group"
            aria-label={t('Balances')}
            style={{ gap: 2, maxWidth: 360 }}
          >
            {[
              { name: t("The bank's balance"), value: bank },
              { name: t('This account after import'), value: imported.account },
              // With other bank accounts filling it, the account holds their
              // rows too: no difference against this bank's balance alone.
              ...(sharedWith.length === 0
                ? [{ name: t('Difference'), value: imported.account - bank }]
                : []),
              ...(imported.pending !== 0
                ? [{ name: t('Pending, in neither'), value: imported.pending }]
                : []),
            ].map(({ name, value }) => (
              <View
                key={name}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={label}>{name}</Text>
                <Text
                  style={{ ...figure, fontSize: 13, color: theme.pageText }}
                >
                  {signedAmount(value, format)}
                </Text>
              </View>
            ))}
          </View>
          {imported.ownRemains &&
            (preview.openingHeld ? (
              <Text style={label}>
                <Trans>
                  Transactions of your own stay in this account. The bank's
                  Starting Balance already here stays too, at its own amount: it
                  is reconciled or split.
                </Trans>
              </Text>
            ) : preview.openingHere ? (
              <Text style={label}>
                <Trans>
                  Transactions of your own stay in this account. The bank's
                  Starting Balance already here stays too, and the sync keeps it
                  at the bank's figure.
                </Trans>
              </Text>
            ) : (
              <Text style={label}>
                <Trans>
                  Transactions of your own stay in this account, so its starting
                  balance stays yours.
                </Trans>
              </Text>
            ))}
        </View>
      )}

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

      {preview.alsoHere.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text
            style={{ fontSize: 13, fontWeight: 600, color: theme.pageText }}
          >
            <Trans>Yours here, with the bank's copy in another account</Trans>
          </Text>
          <View
            role="list"
            aria-label={t(
              "Yours here, with the bank's copy in another account",
            )}
            style={{ gap: 4 }}
          >
            {preview.alsoHere.flatMap(({ transaction, name, rows }) =>
              rows.map(row => (
                <View
                  key={`${transaction.imported_id}:${row.id}`}
                  role="listitem"
                  style={{ gap: 2, fontSize: 13 }}
                >
                  <Text style={{ color: theme.pageText }}>
                    <Text style={{ ...figure, ...label }}>{row.date}</Text>{' '}
                    {row.payee ?? t('No payee')}{' '}
                    <Text style={figure}>
                      {signedAmount(row.amount, format)}
                    </Text>
                  </Text>
                  <Text style={label}>
                    {t(
                      "The bank's copy, {{date}} {{amount}}, is in {{account}}. Both stay.",
                      {
                        date: transaction.date,
                        amount: signedAmount(transaction.amount, format),
                        account: name ?? t('another account'),
                      },
                    )}
                  </Text>
                </View>
              )),
            )}
          </View>
        </View>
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
