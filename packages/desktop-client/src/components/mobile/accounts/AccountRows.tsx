import { DropIndicator, ListBox, useDragAndDrop } from 'react-aria-components';

import { theme } from '@actual-app/components/theme';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';
import type { AccountEntity } from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { useMoveAccountMutation } from '#accounts';
import { useUpdatedAccounts } from '#hooks/useUpdatedAccounts';

import { AccountRow } from './AccountRow';

type AccountRowsProps = {
  label: string;
  accounts: AccountEntity[];
  /** What Wealth knows of them; an account that is not in it has no figure. */
  known: readonly WealthAccount[];
  sources: WealthSources | undefined;
  now: number;
  toReview: Record<string, number> | undefined;
};

const dropIndicator = css({
  '&[data-drop-target]': {
    height: 3,
    backgroundColor: theme.brand,
  },
});

/** Accounts one under another, dragged into another order by a long press. */
export function AccountRows({
  label,
  accounts,
  known,
  sources,
  now,
  toReview,
}: AccountRowsProps) {
  const updatedAccounts = useUpdatedAccounts();
  const { mutate: moveAccount } = useMoveAccountMutation();

  const { dragAndDropHooks } = useDragAndDrop({
    getItems: keys => [...keys].map(key => ({ 'text/plain': String(key) })),
    renderDropIndicator: target => (
      <DropIndicator target={target} className={dropIndicator} />
    ),
    onReorder: ({ keys, target }) => {
      const [id] = [...keys].map(String);
      const moved = accounts.find(account => account.id === id);
      const index = accounts.findIndex(account => account.id === target.key);
      if (!moved || index === -1) return;
      // An account goes before another, or last. The two sides of the budget
      // are ordered apart, so the next one has to be of its own side.
      const next = accounts
        .slice(target.dropPosition === 'before' ? index : index + 1)
        .find(
          account => account.id !== id && account.offbudget === moved.offbudget,
        );
      moveAccount({ id, targetId: next?.id ?? null });
    },
  });

  return (
    <ListBox
      aria-label={label}
      items={accounts}
      dependencies={[known, sources, now, toReview, updatedAccounts]}
      dragAndDropHooks={dragAndDropHooks}
      style={{ borderTop: `1px solid ${theme.tableBorder}` }}
    >
      {account => (
        <AccountRow
          account={account}
          wealth={known.find(({ id }) => id === account.id)}
          sources={sources}
          now={now}
          toReview={toReview?.[account.id]}
          isUpdated={updatedAccounts.includes(account.id)}
        />
      )}
    </ListBox>
  );
}
