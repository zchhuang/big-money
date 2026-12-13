import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { PortfolioAccountSummary } from '@actual-app/core/types/models';
import { format as formatDate } from 'date-fns';

import type { StatusTone } from '#components/banksync/connectionStatus';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useDateFormat } from '#hooks/useDateFormat';
import { useFormat } from '#hooks/useFormat';

import {
  accountStatus,
  formatMoney,
  notCheckedReason,
} from './portfolioFigures';

// The same tones as Source Health and the alerts inbox (BankConnectionRow,
// AlertRow): "needs attention" is whatever they show it in.
const toneColor: Record<StatusTone, string> = {
  ok: theme.noticeText,
  quiet: theme.pageTextSubdued,
  attention: theme.warningText,
  error: theme.errorText,
};

const figure = {
  ...styles.tnum,
  fontFamily: 'var(--font-family-figure)',
};

const COLUMNS = {
  value: 150,
  gain: 150,
  asOf: 110,
  status: 190,
};

function HeaderCell({
  children,
  width,
  align = 'right',
}: {
  children: ReactNode;
  width?: number;
  align?: 'left' | 'right';
}) {
  return (
    <Text
      role="columnheader"
      style={{
        fontSize: 12,
        color: theme.tableHeaderText,
        textAlign: align,
        ...(width ? { width, flexShrink: 0 } : { flex: 1, minWidth: 0 }),
      }}
    >
      {children}
    </Text>
  );
}

/** By name, then id: the server's order is not stable between reads. */
function sortByName(accounts: PortfolioAccountSummary[]) {
  return [...accounts].sort(
    (a, b) =>
      a.name.localeCompare(b.name) || a.accountId.localeCompare(b.accountId),
  );
}

/**
 * Every investment account: its value, gain, when it was read, and its
 * status in Source Health's words. One row per account; on a phone, the
 * name and value on one line, the status under them.
 */
export function PortfolioAccountsTable({
  accounts,
  bareCode,
}: {
  accounts: PortfolioAccountSummary[];
  /** As `formatMoney`'s: the currency a budget without one shows bare. */
  bareCode: string | null;
}) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';
  const unknown = t('unknown');
  const money = (value: PortfolioAccountSummary['total'], signed = false) =>
    value ? formatMoney(value, format, { signed, bareCode }) : unknown;

  return (
    <View
      role="table"
      aria-label={t('Investment accounts')}
      style={{
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      {!isNarrowWidth && (
        <View
          role="row"
          style={{
            flexDirection: 'row',
            gap: 16,
            padding: '8px 16px',
            borderBottom: `1px solid ${theme.tableBorder}`,
          }}
        >
          <HeaderCell align="left">
            <Trans>Account</Trans>
          </HeaderCell>
          <HeaderCell width={COLUMNS.value}>
            <Trans>Value</Trans>
          </HeaderCell>
          <HeaderCell width={COLUMNS.gain}>
            <Trans>Unrealized gain</Trans>
          </HeaderCell>
          <HeaderCell width={COLUMNS.asOf}>
            <Trans>As of</Trans>
          </HeaderCell>
          <HeaderCell width={COLUMNS.status}>
            <Trans>Status</Trans>
          </HeaderCell>
        </View>
      )}
      {sortByName(accounts).map((account, index) => {
        const status = accountStatus(t, account);
        const reason = notCheckedReason(t, account);
        const asOf = account.asOf
          ? formatDate(new Date(account.asOf), dateFormat)
          : '—';
        const value = (
          <Text
            role="cell"
            aria-label={t('Value')}
            style={{
              ...figure,
              textAlign: 'right',
              color: account.total ? theme.pageText : theme.pageTextSubdued,
              ...(isNarrowWidth ? {} : { width: COLUMNS.value, flexShrink: 0 }),
            }}
          >
            <PrivacyFilter>{money(account.total)}</PrivacyFilter>
            {account.total && account.unknownValues > 0 && (
              <Text style={{ color: theme.pageTextSubdued }}>*</Text>
            )}
          </Text>
        );
        const statusCell = (
          <Text
            role="cell"
            aria-label={t('Status')}
            style={{
              ...figure,
              fontSize: 12,
              color: toneColor[status.tone],
              textAlign: isNarrowWidth ? 'left' : 'right',
              ...(isNarrowWidth
                ? {}
                : { width: COLUMNS.status, flexShrink: 0 }),
            }}
          >
            {status.label}
          </Text>
        );
        return (
          <View
            key={account.accountId}
            role="row"
            aria-label={account.name}
            style={{
              flexDirection: isNarrowWidth ? 'column' : 'row',
              alignItems: isNarrowWidth ? 'stretch' : 'baseline',
              gap: isNarrowWidth ? 4 : 16,
              padding: '12px 16px',
              borderTop:
                index === 0 ? undefined : `1px solid ${theme.tableBorder}`,
            }}
          >
            <View
              style={{
                flexDirection: isNarrowWidth ? 'row' : 'column',
                justifyContent: 'space-between',
                alignItems: isNarrowWidth ? 'baseline' : 'stretch',
                gap: isNarrowWidth ? 12 : 2,
                flex: 1,
                minWidth: 0,
              }}
            >
              <View role="cell" style={{ minWidth: 0, gap: 2 }}>
                <Text style={{ fontWeight: 600, color: theme.pageText }}>
                  {account.name}
                </Text>
                {!isNarrowWidth && reason && (
                  <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                    {reason}
                  </Text>
                )}
              </View>
              {isNarrowWidth && value}
            </View>
            {!isNarrowWidth && value}
            {!isNarrowWidth && (
              <Text
                role="cell"
                aria-label={t('Unrealized gain')}
                style={{
                  ...figure,
                  width: COLUMNS.gain,
                  flexShrink: 0,
                  textAlign: 'right',
                  color: account.unrealizedGain
                    ? theme.pageText
                    : theme.pageTextSubdued,
                }}
              >
                <PrivacyFilter>
                  {money(account.unrealizedGain, true)}
                </PrivacyFilter>
              </Text>
            )}
            {!isNarrowWidth && (
              <Text
                role="cell"
                aria-label={t('As of')}
                style={{
                  ...figure,
                  fontSize: 12,
                  width: COLUMNS.asOf,
                  flexShrink: 0,
                  textAlign: 'right',
                  color: theme.pageTextSubdued,
                }}
              >
                {asOf}
              </Text>
            )}
            {isNarrowWidth ? (
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                {statusCell}
                <Text
                  style={{
                    ...figure,
                    fontSize: 12,
                    color: theme.pageTextSubdued,
                  }}
                >
                  {asOf}
                </Text>
              </View>
            ) : (
              statusCell
            )}
          </View>
        );
      })}
    </View>
  );
}
