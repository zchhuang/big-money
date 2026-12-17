import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { AccountEntity } from '@actual-app/core/types/models';

import { AccountDetail } from '#components/accounts/list/AccountDetail';
import {
  accountsInView,
  totalOf,
} from '#components/accounts/list/accountListModel';
import { useAccountsWealth } from '#components/accounts/list/accountsWealth';
import { CellValue, CellValueText } from '#components/spreadsheet/CellValue';
import { TotalFigure } from '#components/wealth/TotalFigure';
import { useNow } from '#components/wealth/useNow';
import { useAccounts } from '#hooks/useAccounts';
import * as bindings from '#spreadsheet/bindings';
import { balanceColor } from '#util/moneyColor';

import { ClearedBalances } from './ClearedBalances';
import { SyncingLabel } from './SyncingLabel';

type AccountHeadingProps = {
  name: string;
  view: string | undefined;
  account: AccountEntity | undefined;
  isReconciling: boolean;
  onOpenMenu: () => void;
};

/** Whose transactions these are, and what it holds. The name opens its menu. */
export function AccountHeading({
  name,
  view,
  account,
  isReconciling,
  onOpenMenu,
}: AccountHeadingProps) {
  const { t } = useTranslation();
  const now = useNow();
  const { data: accounts = [] } = useAccounts();
  const wealth = useAccountsWealth();
  const ready = wealth?.kind === 'ready' ? wealth : null;
  const total =
    ready && totalOf(accountsInView(view, accounts, ready.accounts));
  const known = account && ready?.accounts.find(({ id }) => id === account.id);

  return (
    <View
      style={{ flexShrink: 0, padding: `${spacing.xs}px ${spacing.lg}px 0` }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
        }}
      >
        <h2
          data-testid="account-heading"
          style={{
            flex: 1,
            display: 'flex',
            minWidth: 0,
            margin: `0 -${spacing.sm}px`,
          }}
        >
          <Button
            variant="bare"
            aria-haspopup="dialog"
            onPress={onOpenMenu}
            style={{
              gap: spacing.sm,
              minWidth: 0,
              minHeight: styles.mobileMinHeight,
              padding: `0 ${spacing.sm}px`,
              fontSize: 17,
              fontWeight: 600,
            }}
          >
            <span style={styles.ellipsisText}>
              {account?.closed
                ? t('Closed: {{accountName}}', { accountName: name })
                : name}
            </span>
            <SvgDotsHorizontalTriple
              width={14}
              height={14}
              style={{ flexShrink: 0, color: theme.pageTextSubdued }}
            />
          </Button>
        </h2>
        <span
          style={{
            display: 'flex',
            flexDirection: 'row-reverse',
            flexShrink: 0,
            alignItems: 'baseline',
            gap: spacing.sm,
            fontSize: 17,
            fontWeight: 600,
          }}
          data-testid="transactions-balance"
        >
          {account && known?.balance !== null ? (
            <CellValue<'account', 'balance'>
              binding={bindings.accountBalance(account.id)}
              type="financial"
            >
              {props => (
                <CellValueText
                  {...props}
                  style={{ color: balanceColor(props.value) }}
                />
              )}
            </CellValue>
          ) : (
            total && <TotalFigure total={total} />
          )}
        </span>
      </View>
      {account && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            columnGap: spacing.lg,
            marginTop: -spacing.xs,
            fontSize: 12,
          }}
        >
          <SyncingLabel accountId={account.id}>
            {known && ready && (
              <span>
                <AccountDetail
                  account={known}
                  sources={ready.sources}
                  now={now}
                />
              </span>
            )}
          </SyncingLabel>
          <ClearedBalances
            accountId={account.id}
            isAlwaysShown={isReconciling}
          />
        </View>
      )}
    </View>
  );
}
