import type { ComponentType, SVGProps } from 'react';
import { useTranslation } from 'react-i18next';

import {
  SvgCloudCheck,
  SvgCloudWarning,
} from '@actual-app/components/icons/v1';
import { SvgCloudUnknown } from '@actual-app/components/icons/v2';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

import { useSyncServerStatus } from '#hooks/useSyncServerStatus';
import { useSyncStatus } from '#hooks/useSyncStatus';
import type { SyncState } from '#hooks/useSyncStatus';

type SyncPresentation = {
  Icon:
    | ComponentType<SVGProps<SVGElement>>
    | ComponentType<SVGProps<SVGSVGElement>>;
  color: string;
  label: string;
};

export function SyncStatusLine() {
  const { t } = useTranslation();
  const { isSyncing, syncState, hasSynced } = useSyncStatus();
  const serverStatus = useSyncServerStatus();

  const presentations: Record<
    'syncing' | 'synced' | 'pending' | Exclude<SyncState, null>,
    SyncPresentation
  > = {
    syncing: {
      Icon: SvgCloudCheck,
      color: theme.sidebarTextSubdued,
      label: t('Syncing…'),
    },
    error: {
      Icon: SvgCloudWarning,
      color: theme.sidebarTextFailed,
      label: t('Sync error'),
    },
    offline: {
      Icon: SvgCloudUnknown,
      color: theme.sidebarTextSubdued,
      label: t('Offline'),
    },
    local: {
      Icon: SvgCloudUnknown,
      color: theme.sidebarTextSubdued,
      label: t('Local file'),
    },
    disabled: {
      Icon: SvgCloudUnknown,
      color: theme.sidebarTextSubdued,
      label: t('Sync disabled'),
    },
    pending: {
      Icon: SvgCloudUnknown,
      color: theme.sidebarTextSubdued,
      label: t('Not synced yet'),
    },
    synced: {
      Icon: SvgCloudCheck,
      color: theme.sidebarTextPositive,
      label: t('Synced'),
    },
  };

  // "Synced" only once a sync has succeeded: before that, say whether the
  // server can be reached, never that the budget is backed up.
  const notSyncedKey = serverStatus === 'offline' ? 'offline' : 'pending';
  const statusKey = isSyncing
    ? 'syncing'
    : (syncState ?? (hasSynced ? 'synced' : notSyncedKey));
  const { Icon, color, label } = presentations[statusKey];

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        marginTop: 1,
      }}
    >
      <Icon width={10} height={10} style={{ flexShrink: 0, color }} />
      <Text
        style={{
          fontSize: 11,
          color: theme.sidebarTextSubdued,
          ...styles.ellipsisText,
        }}
      >
        {label}
      </Text>
    </View>
  );
}
