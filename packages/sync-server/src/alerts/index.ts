// Composition entry for alerts (W10, docs/big-money/ALERTS.md).
import type Database from 'better-sqlite3';

import { fetchTransport } from './delivery/bark';
import type { BarkTransport } from './delivery/bark';
import { createDeliveryRepository } from './delivery/repository';
import { createDeliveryService } from './delivery/service';
import { SWITCHABLE_TYPES } from './models';
import type { AlertType, AlertVault, SwitchableType } from './models';
import { createAlertHousekeeping, createAlertRepository } from './repository';
import { createAlertService } from './service';
import { createAlertSettingsRepository } from './settings-repository';
import {
  createAlertSettingsService,
  readPersonSettings,
  readProfileSettings,
} from './settings-service';
import type { SettingsAccount } from './settings-service';

/**
 * One profile's alerts. Build it only for a profile the caller is a member
 * of (requireProfileMiddleware) or the owner of the job acting on it.
 */
function checkProfile(profileId: string) {
  if (
    typeof profileId !== 'string' ||
    !profileId.trim() ||
    profileId.length > 500
  ) {
    throw new Error('invalid-alerts-profile');
  }
}

export function createAlertStore(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
) {
  checkProfile(profileId);
  const settings = createAlertSettingsRepository(db, vault, profileId);
  return createAlertService(createAlertRepository(db, vault, profileId), {
    isEnabled: type =>
      isSwitchable(type) ? readProfileSettings(settings)[type].enabled : true,
  });
}

function isSwitchable(type: AlertType): type is SwitchableType {
  return SWITCHABLE_TYPES.some(switchable => switchable === type);
}

/**
 * One profile's alert settings, with each person's own. `accounts` lists
 * this profile's accounts, to check what a change names.
 */
export function createAlertSettings(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
  accounts: () => SettingsAccount[],
) {
  checkProfile(profileId);
  const alerts = createAlertStore(db, vault, profileId);
  return createAlertSettingsService(
    createAlertSettingsRepository(db, vault, profileId),
    { accounts, resolveType: (type, now) => alerts.resolveType(type, now) },
  );
}

export { createAlertHousekeeping };
/**
 * One profile's phone delivery (W10 M3). `enqueue` queues the delivery job
 * and `onChannelGone` an evaluation; both are given by the caller, which
 * holds the job runtime.
 */
export function createAlertDelivery(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
  options: {
    enqueue: (channelId: string, runAt: number) => void;
    onChannelGone: () => void;
    transport?: BarkTransport;
    now?: () => number;
  },
) {
  checkProfile(profileId);
  const settings = createAlertSettingsRepository(db, vault, profileId);
  return createDeliveryService({
    repository: createDeliveryRepository(db, vault, profileId),
    alerts: createAlertStore(db, vault, profileId),
    person: userId => readPersonSettings(settings, userId),
    transport: options.transport ?? fetchTransport,
    enqueue: options.enqueue,
    onChannelGone: options.onChannelGone,
    now: options.now,
  });
}

/** The profile's phones, for their stopped-phone alerts. */
export function readAlertChannels(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
) {
  checkProfile(profileId);
  return createDeliveryRepository(db, vault, profileId).profileChannels();
}

export type { AlertHousekeeping } from './repository';
export type * from './models';
export { createAlertsRouter } from './router';
export type { OpenAlerts } from './router';
export {
  enqueueEvaluation,
  evaluateJob,
  scheduleSweep,
  sweepJob,
} from './jobs';
export {
  connectionAttention,
  connectionKey,
} from './sources/connection-attention';
export { channelAttention } from './sources/channel-attention';
export { backupAttention } from './sources/backup-attention';
export { backupKeyChanged } from './sources/backup-key-changed';
export {
  readLargeTransactions,
  readLowBalances,
  readProfileReports,
} from './readers';
export { readEndedBudgetMonths } from './budget-reports';
export { isSettingsRefusal } from './settings-service';
export type { AlertSettingsService, SettingsAccount } from './settings-service';
export type { FinancialReads } from './readers';
export { deliverJob, enqueueDelivery, DELIVER_JOB } from './delivery/jobs';
export { createDeliveryRouter } from './delivery/router';
export type { OpenDelivery } from './delivery/router';
export type { DeliveryService } from './delivery/service';
