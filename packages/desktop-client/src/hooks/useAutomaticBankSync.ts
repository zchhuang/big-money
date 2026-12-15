import { useEffect, useEffectEvent } from 'react';

import type { AccountEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { useSyncAndDownloadMutation } from '#accounts';
import { financialQueries, mappedAccountIds } from '#financial/queries';
import { useAccounts } from '#hooks/useAccounts';
import { useLocalPref } from '#hooks/useLocalPref';
import { useSyncedPref } from '#hooks/useSyncedPref';
import { useSyncServerStatus } from '#hooks/useSyncServerStatus';

// How often we check whether a sync is due. A sync can only ever be late by up
// to one check, so this just needs to stay comfortably shorter than
// MIN_CUSTOM_INTERVAL_MINUTES below. Checking every minute keeps the timer
// cheap while staying well inside that.
const CHECK_INTERVAL_MS = 60 * 1000;

const MINUTE_MS = 60 * 1000;

/**
 * Shortest interval the custom interval control will produce. Banks rate-limit
 * how often accounts can be refreshed, and syncing more often than this mostly
 * burns that allowance without returning anything new.
 *
 * Lives here rather than with the control so it sits next to CHECK_INTERVAL_MS:
 * lowering it below that would make syncs land noticeably late.
 */
export const MIN_CUSTOM_INTERVAL_MINUTES = 15;

/** Converts the `bank-sync-interval` preference (in minutes) to milliseconds. */
export function parseBankSyncInterval(interval: string | undefined) {
  const minutes = parseInt(interval ?? '0', 10);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * MINUTE_MS : 0;
}

type IsAutomaticSyncDueArgs = {
  now: number;
  intervalMs: number;
  /** Epoch ms of the last automatic refresh attempted by this device. */
  lastAutomaticRun: number | undefined;
  /** Open budget accounts mapped from a Plaid connection. */
  mappedAccounts: AccountEntity[];
  /** The refresh goes through the sync server, so it must be reachable. */
  isServerOnline: boolean;
};

/**
 * Decides whether an automatic refresh of Plaid-mapped accounts should run
 * right now. Big Money connects accounts only through Plaid, so only mapped
 * accounts count; Actual's own bank-sync links are not refreshed.
 *
 * The server's jobs keep collecting from Plaid; this brings what they
 * collected into the budget (`financial-sync`) without a click. Plaid writes
 * no `last_sync` on budget accounts, so this device's last attempt is the
 * reference point.
 */
export function isAutomaticSyncDue({
  now,
  intervalMs,
  lastAutomaticRun,
  mappedAccounts,
  isServerOnline,
}: IsAutomaticSyncDueArgs) {
  if (intervalMs <= 0 || !isServerOnline) {
    return false;
  }

  if (!mappedAccounts.some(({ closed, tombstone }) => !closed && !tombstone)) {
    return false;
  }

  return lastAutomaticRun == null || now - lastAutomaticRun >= intervalMs;
}

/**
 * Periodically brings Plaid data into the budget while the app is open,
 * based on the `bank-sync-interval` preference.
 */
export function useAutomaticBankSync() {
  const [interval] = useSyncedPref('bank-sync-interval');
  const [lastAutomaticRun, setLastAutomaticRun] = useLocalPref(
    'bankSync.lastAutomaticRun',
  );
  const { data: accounts = [] } = useAccounts();
  const { data: financialAccounts = [] } = useQuery(
    financialQueries.accounts(),
  );
  const mappedIds = mappedAccountIds(financialAccounts);
  const mappedAccounts = accounts.filter(account =>
    mappedIds.includes(account.id),
  );
  const syncAndDownload = useSyncAndDownloadMutation();
  const serverStatus = useSyncServerStatus();

  const intervalMs = parseBankSyncInterval(interval);

  const maybeSync = useEffectEvent(() => {
    const now = Date.now();

    if (
      !isAutomaticSyncDue({
        now,
        intervalMs,
        lastAutomaticRun,
        mappedAccounts,
        isServerOnline: serverStatus === 'online',
      })
    ) {
      return;
    }

    setLastAutomaticRun(now);
    syncAndDownload.mutate({});
  });

  useEffect(() => {
    if (intervalMs <= 0) {
      return;
    }

    maybeSync();

    const timer = setInterval(maybeSync, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
    // Checked again as soon as mapped accounts load or the server comes
    // online, so the first refresh after opening does not wait a minute.
  }, [intervalMs, mappedAccounts.length, serverStatus]);
}
