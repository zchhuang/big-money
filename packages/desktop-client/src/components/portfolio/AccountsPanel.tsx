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
import { DropLine } from '#components/reorder/DropLine';
import { Grip } from '#components/reorder/Grip';
import {
  REORDER_ROOT,
  reorderItem,
  useReorder,
} from '#components/reorder/useReorder';
import { useSavedOrder } from '#components/reorder/useSavedOrder';
import { WealthPanel } from '#components/wealth/WealthPanel';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import { Amount } from './Amount';
import { addUp, percentOf } from './holdingRows';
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
  const [, setAccountOrder] = useSavedOrder('portfolio-account-order');
  const reorder = useReorder(
    [accounts.map(entry => entry.accountId)],
    setAccountOrder,
  );
  // Wealth adds up the budget's accounts, so its investments leave these out.
  const outside = accounts.filter(entry => entry.actualAccountId === null);
  return (
    <WealthPanel title={t('Accounts')}>
      <ul
        {...REORDER_ROOT}
        style={{ margin: 0, padding: 0, listStyle: 'none' }}
      >
        {accounts.map(account => {
          const status = accountStatus(t, account, isPrivate ? null : money);
          const reason = notCheckedReason(t, account);
          const value = account.total && BigInt(account.total.minor);
          const share = percentOf(value, total && BigInt(total.minor));
          return (
            <li
              key={account.accountId}
              aria-label={account.name}
              {...reorderItem(account.accountId)}
              style={{
                position: 'relative',
                opacity:
                  reorder.draggedId === account.accountId ? 0.5 : undefined,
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
              {/* In the panel's own margin. */}
              <Grip
                grip={reorder.gripFor(account.accountId)}
                name={account.name}
                style={{
                  position: 'absolute',
                  left: -15,
                  top: 0,
                  bottom: 0,
                  width: 14,
                }}
              />
            </li>
          );
        })}
      </ul>
      <DropLine place={reorder.line} />
      <View
        style={{
          display: 'block',
          paddingTop: 9,
          borderTop: `1px solid ${theme.tableBorder}`,
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        {outside.length > 0 && (
          <div style={{ marginBottom: 6 }}>
            {t('Net worth leaves out {{count}} of these accounts', {
              count: outside.length,
              defaultValue_one: 'Net worth leaves out {{count}} account here',
            })}
            {', '}
            <Amount
              sum={addUp(
                outside.map(entry => entry.total && BigInt(entry.total.minor)),
              )}
              money={money}
            />
            {': '}
            <Trans>not in this budget.</Trans>
          </div>
        )}
        <Trans>
          Next to your cash and debts:{' '}
          <PortfolioLink to="/wealth/made-of">What it's made of</PortfolioLink>
        </Trans>
      </View>
    </WealthPanel>
  );
}
