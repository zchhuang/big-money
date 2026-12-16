import { useState } from 'react';
import type { ReactNode } from 'react';
import { Tree } from 'react-aria-components';
import type { Key } from 'react-aria-components';

import type { AccountEntity } from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { AccountGroupHeader } from './AccountGroupHeader';
import { AccountRow } from './AccountRow';
import { TreeItemEditingContext } from './treeItemEditing';
import { treeKeys } from './treeKeys';
import { useAccountTreeDragAndDrop } from './useAccountTreeDragAndDrop';
import type { AccountTreeSide } from './useAccountTreeDragAndDrop';
import type { GroupBucket } from './useSidebarAccountTree';

type AccountTreeProps = {
  label: string;
  side: AccountTreeSide;
  buckets: GroupBucket[];
  showSyncDot: boolean;
  isDragDisabled: boolean;
  isBucketOpen?: (bucket: GroupBucket) => boolean;
  onToggleBucket?: (bucket: GroupBucket) => void;
  /** The balance to show for these accounts; the sum of their rows without it. */
  /** `account` is given for the row of one, not for a group of one. */
  renderFigure?: (
    accounts: AccountEntity[],
    account?: AccountEntity,
  ) => ReactNode;
  /** A second line under an account's name. */
  renderDetail?: (account: AccountEntity) => ReactNode;
};

export function AccountTree({
  label,
  side,
  buckets,
  showSyncDot,
  isDragDisabled,
  isBucketOpen,
  onToggleBucket,
  renderFigure,
  renderDetail,
}: AccountTreeProps) {
  const { dragAndDropHooks, isGroupDropZoneActive, isDraggingGroup } =
    useAccountTreeDragAndDrop({ side, buckets, isDisabled: isDragDisabled });
  const [editingKey, setEditingKey] = useState<Key | null>(null);

  const groupBuckets = buckets.filter(bucket => bucket.group != null);
  const expandedKeys = new Set<Key>(
    groupBuckets
      .filter(bucket => !isDraggingGroup && (isBucketOpen?.(bucket) ?? true))
      .map(bucket => treeKeys.group(bucket.group?.id ?? '')),
  );

  const onExpandedChange = (keys: Set<Key>) => {
    for (const bucket of groupBuckets) {
      const key = treeKeys.group(bucket.group?.id ?? '');
      if (keys.has(key) !== expandedKeys.has(key)) {
        onToggleBucket?.(bucket);
      }
    }
  };

  return (
    <TreeItemEditingContext.Provider value={{ editingKey, setEditingKey }}>
      <Tree
        aria-label={label}
        selectionMode="none"
        // In "arrow" mode, rows capture Left/Right to move focus between their
        // children, which pulls focus out of the rename input and ends editing.
        keyboardNavigationBehavior={editingKey == null ? 'arrow' : 'tab'}
        expandedKeys={expandedKeys}
        onExpandedChange={onExpandedChange}
        dragAndDropHooks={dragAndDropHooks}
        className={css({ outline: 'none' })}
      >
        {buckets.map(bucket =>
          bucket.group == null ? (
            bucket.accounts.map(account => (
              <AccountRow
                key={treeKeys.account(account.id)}
                account={account}
                isClosed={side === 'closed'}
                showSyncDot={showSyncDot}
                figure={renderFigure?.([account], account)}
                detail={renderDetail?.(account)}
              />
            ))
          ) : (
            <AccountGroupHeader
              key={treeKeys.group(bucket.group.id)}
              group={bucket.group}
              side={side === 'off' ? 'off' : 'on'}
              accounts={bucket.accounts}
              failedCount={bucket.failedCount}
              showSyncDot={showSyncDot}
              isDropZoneActive={isGroupDropZoneActive(bucket.group.id)}
              renderFigure={renderFigure}
              renderDetail={renderDetail}
            />
          ),
        )}
      </Tree>
    </TreeItemEditingContext.Provider>
  );
}
