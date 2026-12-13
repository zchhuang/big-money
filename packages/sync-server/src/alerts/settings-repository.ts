// Alert settings storage: a profile's choices, one row per switchable type
// with its parameters sealed (they hold amounts and account ids), and each
// person's own timezone and summary time. Every query is scoped.
import type Database from 'better-sqlite3';

import { DEFAULT_QUIET_HOURS } from './delivery/quiet-hours';
import type { QuietHours } from './delivery/quiet-hours';
import type { AlertVault, PersonAlertSettings, SwitchableType } from './models';

export type StoredTypeSetting = {
  enabled: boolean;
  /** Opened parameters, or null when none were saved. */
  params: unknown;
  /** When it was last turned on (epoch ms), if it ever was. */
  enabledAt: number | null;
};

/** Stored as `HH:MM-HH:MM` or `none`; NULL (never set) is the default. */
function readQuietHours(stored: string | null): QuietHours {
  if (stored === null) return DEFAULT_QUIET_HOURS;
  const match = /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(stored);
  return match ? { start: match[1], end: match[2] } : null;
}

// One warning per profile and type for each process, with no data in it.
const warned = new Set<string>();
function warnUnreadable(profileId: string, type: SwitchableType) {
  const key = `${profileId}\u0000${type}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn('alert-settings-unreadable', { type });
}

export function createAlertSettingsRepository(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
) {
  function context(type: SwitchableType) {
    return `alert-settings:${profileId}:${type}`;
  }

  return {
    /** Runs `fn` in one write transaction, taking the lock before reading. */
    transaction<T>(fn: () => T): T {
      return db.transaction(fn).immediate();
    },

    typeSetting(type: SwitchableType): StoredTypeSetting | null {
      const row = db
        .prepare<
          [string, string],
          { enabled: number; params: string | null; enabled_at: number | null }
        >(
          `SELECT enabled, params, enabled_at FROM alert_profile_settings
           WHERE profile_id = ? AND type = ?`,
        )
        .get(profileId, type);
      if (!row) return null;
      let params: unknown = null;
      if (row.params !== null) {
        try {
          params = vault.open(row.params, context(type));
        } catch {
          // Unreadable (another key, or damaged): the defaults, never a
          // failed evaluation, which would stop connection alerts too.
          warnUnreadable(profileId, type);
          return null;
        }
      }
      return {
        enabled: row.enabled === 1,
        params,
        enabledAt: row.enabled_at,
      };
    },

    saveTypeSetting(
      type: SwitchableType,
      setting: StoredTypeSetting,
      now: number,
    ) {
      db.prepare(
        `INSERT INTO alert_profile_settings
           (profile_id, type, enabled, params, enabled_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, type) DO UPDATE SET
           enabled = excluded.enabled, params = excluded.params,
           enabled_at = excluded.enabled_at, updated_at = excluded.updated_at`,
      ).run(
        profileId,
        type,
        setting.enabled ? 1 : 0,
        setting.params === null
          ? null
          : vault.seal(setting.params, context(type)),
        setting.enabledAt,
        now,
      );
    },

    person(userId: string): PersonAlertSettings | null {
      const row = db
        .prepare<
          [string],
          {
            timezone: string | null;
            summary_time: string;
            quiet_hours: string | null;
            lock_screen: string | null;
          }
        >(
          `SELECT timezone, summary_time, quiet_hours, lock_screen
           FROM alert_person_settings WHERE user_id = ?`,
        )
        .get(userId);
      return row
        ? {
            timezone: row.timezone,
            summaryTime: row.summary_time,
            quietHours: readQuietHours(row.quiet_hours),
            lockScreen: row.lock_screen === 'generic' ? 'generic' : 'detailed',
          }
        : null;
    },

    savePerson(userId: string, person: PersonAlertSettings, now: number) {
      db.prepare(
        `INSERT INTO alert_person_settings
           (user_id, timezone, summary_time, quiet_hours, lock_screen, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           timezone = excluded.timezone, summary_time = excluded.summary_time,
           quiet_hours = excluded.quiet_hours, lock_screen = excluded.lock_screen,
           updated_at = excluded.updated_at`,
      ).run(
        userId,
        person.timezone,
        person.summaryTime,
        person.quietHours
          ? `${person.quietHours.start}-${person.quietHours.end}`
          : 'none',
        person.lockScreen,
        now,
      );
    },
  };
}

export type AlertSettingsRepository = ReturnType<
  typeof createAlertSettingsRepository
>;
