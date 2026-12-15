import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  PortfolioAccountSummary,
  PortfolioTotals,
} from '@actual-app/core/types/models';

import { toneColor } from '#components/banksync/toneColor';
import { FinancialText } from '#components/FinancialText';
import { WealthPanel } from '#components/wealth/WealthPanel';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { Amount } from './Amount';
import { percentOf } from './holdingRows';
import {
  accountStatus,
  formatPercent,
  notCheckedReason,
} from './portfolioFigures';
import { accountPath, PortfolioLink } from './PortfolioLink';
import type { MoneyFormat } from './usePortfolioMoney';

type AccountsPanelProps = {
  /** In the order to show them. */
  accounts: readonly PortfolioAccountSummary[];
  total: PortfolioTotals['total'];
  money: MoneyFormat;
};

/** Each account's value, share, and whether it can be trusted. */
export function AccountsPanel({ accounts, total, money }: AccountsPanelProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  return (
    <WealthPanel title={t('Accounts')}>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {accounts.map(account => {
          const status = accountStatus(t, account, isPrivate ? null : money);
          const reason = notCheckedReason(t, account);
          const value = account.total && BigInt(account.total.minor);
          const share = percentOf(value, total && BigInt(total.minor));
          return (
            <li
              key={account.accountId}
              aria-label={account.name}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                padding: '9px 0',
                borderTop: `1px solid ${theme.tableBorder}`,
              }}
            >
              <View style={{ minWidth: 0, gap: 1 }}>
                <span>
                  <PortfolioLink to={accountPath(account.accountId)}>
                    {account.name}
                  </PortfolioLink>
                </span>
                <span style={{ fontSize: 12, color: toneColor[status.tone] }}>
                  {status.label}
                </span>
                {reason && (
                  <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                    {reason}
                  </span>
                )}
                {account.asOf && (
                  <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                    {t('read {{date}}', {
                      date: monthUtils.format(
                        new Date(account.asOf),
                        'MMM d',
                        locale,
                      ),
                    })}
                  </span>
                )}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 1 }}>
                <Amount
                  sum={{ value, missing: account.unknownValues }}
                  money={money}
                />
                {share !== null && (
                  <FinancialText
                    style={{ fontSize: 12, color: theme.pageTextSubdued }}
                  >
                    {formatPercent(share)}
                  </FinancialText>
                )}
              </View>
            </li>
          );
        })}
      </ul>
      <span
        style={{
          paddingTop: 9,
          borderTop: `1px solid ${theme.tableBorder}`,
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        <Trans>
          Next to your cash and debts:{' '}
          <PortfolioLink to="/wealth/made-of">What it's made of</PortfolioLink>
        </Trans>
      </span>
    </WealthPanel>
  );
}
