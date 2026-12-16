import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { RecentChange } from '@actual-app/core/shared/wealth/addUpParts';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';

import { useLocale } from '#hooks/useLocale';

import { ChangeFigure } from './ChangeFigure';

type ChangeListProps = {
  changes: readonly RecentChange[];
  accounts: readonly WealthAccount[];
};

/** Rows that changed net worth: the day, who, where and how much. */
export function ChangeList({ changes, accounts }: ChangeListProps) {
  const locale = useLocale();
  return (
    <>
      {changes.map(change => {
        const account = accounts.find(entry => entry.id === change.account);
        return (
          <View
            key={change.id}
            style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}
          >
            <span
              style={{
                ...styles.tnum,
                fontSize: 12,
                color: theme.pageTextSubdued,
                width: 48,
                flexShrink: 0,
              }}
            >
              {monthUtils.format(change.date, 'MMM d', locale)}
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {[change.payee || change.notes, account?.name]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <ChangeFigure amount={change.amount} />
          </View>
        );
      })}
    </>
  );
}
