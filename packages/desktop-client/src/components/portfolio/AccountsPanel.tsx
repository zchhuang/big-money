import { useTranslation } from 'react-i18next';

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
import type { MoneyFormat } from './usePortfolioMoney';

type AccountsPanelProps = {
  accounts: readonly PortfolioAccountSummary[];
  total: PortfolioTotals['total'];
  money: MoneyFormat;
};

function minorOf({ total }: PortfolioAccountSummary) {
  return total && BigInt(total.minor);
}

/** The largest first, the unknown last, then by name. */
function bySize(a: PortfolioAccountSummary, b: PortfolioAccountSummary) {
  const left = minorOf(a);
  const right = minorOf(b);
  if (left !== right) {
    if (left === null) return 1;
    if (right === null) return -1;
    return left > right ? -1 : 1;
  }
  return a.name.localeCompare(b.name) || a.accountId.localeCompare(b.accountId);
}

/** Each account's value, share, and whether it can be trusted. */
export function AccountsPanel({ accounts, total, money }: AccountsPanelProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const isPrivate = usePrivacyMode();
  return (
    <WealthPanel title={t('Accounts')}>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {[...accounts].sort(bySize).map(account => {
          const status = accountStatus(t, account, isPrivate ? null : money);
          const reason = notCheckedReason(t, account);
          const value = minorOf(account);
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
                <span>{account.name}</span>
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
                  sum={{
                    value,
                    // Not read yet is unknown too, with no holding to count.
                    missing: value === null ? 1 : account.unknownValues,
                  }}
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
    </WealthPanel>
  );
}
