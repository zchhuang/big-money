import { ListBoxItem } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';
import type { AccountEntity } from '@actual-app/core/types/models';

import { AccountDetail } from '#components/accounts/list/AccountDetail';
import { ToReview } from '#components/accounts/list/ToReview';
import { TotalFigure } from '#components/wealth/TotalFigure';
import { useNavigate } from '#hooks/useNavigate';

import { SyncingLabel } from './SyncingLabel';

type AccountRowProps = {
  account: AccountEntity;
  wealth: WealthAccount | undefined;
  sources: WealthSources | undefined;
  now: number;
  toReview: number | undefined;
  /** New transactions came in that nobody looked at yet. */
  isUpdated: boolean;
};

export function AccountRow({
  account,
  wealth,
  sources,
  now,
  toReview,
  isUpdated,
}: AccountRowProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <ListBoxItem
      id={account.id}
      textValue={account.name}
      data-testid="account-list-item"
      style={{ outlineOffset: -2 }}
    >
      {/* Not the row's own action: the row would take the tap for a drag. */}
      <Button
        variant="bare"
        aria-label={t('View {{name}} transactions', { name: account.name })}
        onPress={() => void navigate(`/accounts/${account.id}`)}
        style={{
          display: 'flex',
          width: '100%',
          borderRadius: 0,
          textAlign: 'left',
          alignItems: 'center',
          gap: spacing.sm,
          minHeight: 52,
          padding: `${spacing.xs}px ${spacing.lg}px`,
          backgroundColor: theme.tableBackground,
          borderBottom: `1px solid ${theme.tableBorder}`,
          color: theme.pageText,
          fontSize: 15,
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            data-testid="account-name"
            style={{
              ...styles.ellipsisText,
              fontWeight: isUpdated ? 600 : 400,
            }}
          >
            {account.name}
          </div>
          <div style={{ ...styles.ellipsisText, fontSize: 12 }}>
            <SyncingLabel accountId={account.id}>
              {wealth && sources && (
                <AccountDetail
                  account={wealth}
                  sources={sources}
                  now={now}
                  isBrief
                />
              )}
            </SyncingLabel>
          </div>
        </div>
        <ToReview count={toReview} />
        <span data-testid="account-balance" style={{ flexShrink: 0 }}>
          {wealth && (
            <TotalFigure total={{ value: wealth.balance, unknown: 0 }} />
          )}
        </span>
      </Button>
    </ListBoxItem>
  );
}
