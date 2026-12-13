import { useEffect, useState } from 'react';

import { listen } from '@actual-app/core/platform/client/connection';

import { useMetadataPref } from '#hooks/useMetadataPref';

export type SyncState = null | 'offline' | 'local' | 'disabled' | 'error';

// The budget whose last sync succeeded, kept across remounts: the phone
// sidebar mounts each time it opens and must not forget a finished sync.
let lastSyncedFileId: string | null = null;

type UseSyncStatusOpts = {
  syncingEndDelayMs?: number;
};

export function useSyncStatus({
  syncingEndDelayMs = 0,
}: UseSyncStatusOpts = {}): {
  isSyncing: boolean;
  syncState: SyncState;
  /** A sync of the open budget has succeeded since it was opened. */
  hasSynced: boolean;
} {
  const [cloudFileId] = useMetadataPref('cloudFileId');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>(null);
  const [syncedFileId, setSyncedFileId] = useState(lastSyncedFileId);

  useEffect(() => {
    let endTimeout: ReturnType<typeof setTimeout> | null = null;

    const unlisten = listen('sync-event', event => {
      if (event.type === 'start') {
        if (endTimeout) {
          clearTimeout(endTimeout);
          endTimeout = null;
        }
        setIsSyncing(true);
        setSyncState(null);
      } else if (syncingEndDelayMs > 0) {
        endTimeout = setTimeout(() => {
          setIsSyncing(false);
          endTimeout = null;
        }, syncingEndDelayMs);
      } else {
        setIsSyncing(false);
      }

      if (event.type === 'error') {
        if (event.subtype === 'network') {
          setSyncState('offline');
        } else if (!cloudFileId) {
          setSyncState('local');
        } else {
          setSyncState('error');
        }
      } else if (event.type === 'success') {
        setSyncState(event.syncDisabled ? 'disabled' : null);
        lastSyncedFileId = cloudFileId ?? null;
        setSyncedFileId(lastSyncedFileId);
      }
    });

    return () => {
      if (endTimeout) {
        clearTimeout(endTimeout);
      }
      unlisten();
    };
  }, [cloudFileId, syncingEndDelayMs]);

  const hasSynced = Boolean(cloudFileId) && syncedFileId === cloudFileId;
  return { isSyncing, syncState, hasSynced };
}
