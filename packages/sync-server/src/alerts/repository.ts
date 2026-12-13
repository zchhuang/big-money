// Alerts storage for one financial profile: every query is scoped to it, and
// payloads are sealed with the vault, bound to their profile and alert id.
import type Database from 'better-sqlite3';

import type {
  AlertOccurrence,
  AlertSeverity,
  AlertState,
  AlertType,
  AlertVault,
} from './models';

export type AlertRow = {
  id: string;
  type: AlertType;
  dedupeKey: string;
  severity: AlertSeverity;
  state: AlertState;
  variant: string;
  payload: unknown;
  openedAt: number;
  lastSeenAt: number;
  changedAt: number;
  resolvedAt: number | null;
};

export type AlertUserRow = AlertRow & {
  readAt: number | null;
  dismissedAt: number | null;
};

type StoredRow = {
  id: string;
  type: AlertType;
  dedupe_key: string;
  severity: AlertSeverity;
  state: AlertState;
  variant: string;
  payload: string;
  opened_at: number;
  last_seen_at: number;
  changed_at: number;
  resolved_at: number | null;
};

type StoredUserRow = StoredRow & {
  read_at: number | null;
  dismissed_at: number | null;
};

const COLUMNS =
  'id, type, dedupe_key, severity, state, variant, payload, opened_at, last_seen_at, changed_at, resolved_at';

export function createAlertRepository(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
) {
  function context(id: string) {
    return `alert:${profileId}:${id}`;
  }
  function toRow(
    row: StoredRow,
    open: (sealed: string, aad: string) => unknown = (sealed, aad) =>
      vault.open(sealed, aad),
  ): AlertRow {
    return {
      id: row.id,
      type: row.type,
      dedupeKey: row.dedupe_key,
      severity: row.severity,
      state: row.state,
      variant: row.variant,
      payload: open(row.payload, context(row.id)),
      openedAt: row.opened_at,
      lastSeenAt: row.last_seen_at,
      changedAt: row.changed_at,
      resolvedAt: row.resolved_at,
    };
  }

  function openOrUndefined(sealed: string, aad: string): unknown {
    try {
      return vault.open(sealed, aad);
    } catch {
      return undefined;
    }
  }

  return {
    /** Runs `fn` in one write transaction, taking the lock before reading. */
    transaction<T>(fn: () => T): T {
      return db.transaction(fn).immediate();
    },

    find(type: AlertType, dedupeKey: string): AlertRow | null {
      const row = db
        .prepare<[string, string, string], StoredRow>(
          `SELECT ${COLUMNS} FROM alerts WHERE profile_id = ? AND type = ? AND dedupe_key = ?`,
        )
        .get(profileId, type, dedupeKey);
      return row ? toRow(row) : null;
    },

    insert(row: AlertRow) {
      db.prepare(
        `INSERT INTO alerts (profile_id, ${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        profileId,
        row.id,
        row.type,
        row.dedupeKey,
        row.severity,
        row.state,
        row.variant,
        vault.seal(row.payload, context(row.id)),
        row.openedAt,
        row.lastSeenAt,
        row.changedAt,
        row.resolvedAt,
      );
    },

    update(row: AlertRow) {
      db.prepare(
        `UPDATE alerts SET severity = ?, state = ?, variant = ?, payload = ?,
           opened_at = ?, last_seen_at = ?, changed_at = ?, resolved_at = ?
         WHERE profile_id = ? AND id = ?`,
      ).run(
        row.severity,
        row.state,
        row.variant,
        vault.seal(row.payload, context(row.id)),
        row.openedAt,
        row.lastSeenAt,
        row.changedAt,
        row.resolvedAt,
        profileId,
        row.id,
      );
    },

    /** When this type was last evaluated for the profile, if ever. */
    evaluatedAt(type: AlertType): number | null {
      const row = db
        .prepare<[string, string], { evaluated_at: number }>(
          `SELECT evaluated_at FROM alert_evaluations WHERE profile_id = ? AND type = ?`,
        )
        .get(profileId, type);
      return row?.evaluated_at ?? null;
    },

    setEvaluatedAt(type: AlertType, at: number) {
      db.prepare(
        `INSERT INTO alert_evaluations (profile_id, type, evaluated_at) VALUES (?, ?, ?)
         ON CONFLICT(profile_id, type) DO UPDATE SET evaluated_at = excluded.evaluated_at`,
      ).run(profileId, type, at);
    },

    /** Every alert of a type, open or resolved: ids and keys only. */
    keys(type: AlertType): { id: string; dedupeKey: string }[] {
      return db
        .prepare<[string, string], { id: string; dedupe_key: string }>(
          `SELECT id, dedupe_key FROM alerts WHERE profile_id = ? AND type = ?`,
        )
        .all(profileId, type)
        .map(row => ({ id: row.id, dedupeKey: row.dedupe_key }));
    },

    /** Deletes an alert and what each member did with it. */
    remove(id: string) {
      db.prepare(
        `DELETE FROM alert_user_state WHERE profile_id = ? AND alert_id = ?`,
      ).run(profileId, id);
      db.prepare(`DELETE FROM alerts WHERE profile_id = ? AND id = ?`).run(
        profileId,
        id,
      );
    },

    /** Open alerts of a type: their ids and keys, without opening payloads. */
    openKeys(type: AlertType): { id: string; dedupeKey: string }[] {
      return db
        .prepare<[string, string], { id: string; dedupe_key: string }>(
          `SELECT id, dedupe_key FROM alerts WHERE profile_id = ? AND type = ? AND state = 'open'`,
        )
        .all(profileId, type)
        .map(row => ({ id: row.id, dedupeKey: row.dedupe_key }));
    },

    /**
     * Alerts of a type that are open or opened at `openedSince` or later,
     * payloads opened. A row that cannot be opened is left out.
     */
    openOrSince(type: AlertType, openedSince: number): AlertRow[] {
      return db
        .prepare<[string, string, number], StoredRow>(
          `SELECT ${COLUMNS} FROM alerts
           WHERE profile_id = ? AND type = ? AND (state = 'open' OR opened_at >= ?)`,
        )
        .all(profileId, type, openedSince)
        .map(row => toRow(row, openOrUndefined))
        .filter(row => row.payload !== undefined);
    },

    /** When an event source first saw each subject ready (epoch ms). */
    marks(type: AlertType): Map<string, number> {
      return new Map(
        db
          .prepare<[string, string], { subject: string; marked_at: number }>(
            `SELECT subject, marked_at FROM alert_subject_marks WHERE profile_id = ? AND type = ?`,
          )
          .all(profileId, type)
          .map(row => [row.subject, row.marked_at]),
      );
    },

    /** Sets a subject's mark once; a mark already set is kept. */
    setMark(type: AlertType, subject: string, at: number) {
      db.prepare(
        `INSERT OR IGNORE INTO alert_subject_marks (profile_id, type, subject, marked_at) VALUES (?, ?, ?, ?)`,
      ).run(profileId, type, subject, at);
    },

    removeMark(type: AlertType, subject: string) {
      db.prepare(
        `DELETE FROM alert_subject_marks WHERE profile_id = ? AND type = ? AND subject = ?`,
      ).run(profileId, type, subject);
    },

    /**
     * A dedupe key that does not show what it stands for: a keyed digest
     * of the type and the source's own key, keyed per profile.
     */
    keyFor(type: AlertType, key: string): string {
      return vault.digest(`${type}\u0000${key}`, `alert-key:${profileId}`);
    },

    /** Resolves every open alert of a type. */
    resolveAll(type: AlertType, now: number) {
      db.prepare(
        `UPDATE alerts SET state = 'resolved', resolved_at = ?
         WHERE profile_id = ? AND type = ? AND state = 'open'`,
      ).run(now, profileId, type);
    },

    resolve(id: string, now: number) {
      db.prepare(
        `UPDATE alerts SET state = 'resolved', resolved_at = ?
         WHERE profile_id = ? AND id = ? AND state = 'open'`,
      ).run(now, profileId, id);
    },

    /**
     * Open alerts and those resolved since `resolvedSince`, with what this
     * person did with each. Newest change first. A payload that cannot be
     * opened comes back as `undefined`, for the caller to skip.
     */
    listFor(
      userId: string,
      resolvedSince: number | null,
      limit: number,
    ): AlertUserRow[] {
      return db
        .prepare<[string, string, number, number], StoredUserRow>(
          `SELECT ${COLUMNS.split(', ')
            .map(column => `a.${column}`)
            .join(', ')}, s.read_at, s.dismissed_at
           FROM alerts a
           LEFT JOIN alert_user_state s
             ON s.profile_id = a.profile_id AND s.alert_id = a.id AND s.user_id = ?
           WHERE a.profile_id = ?
             AND (a.state = 'open' OR a.resolved_at >= ?)
           ORDER BY a.state = 'open' DESC, a.changed_at DESC, a.id
           LIMIT ?`,
        )
        .all(userId, profileId, resolvedSince ?? Number.MAX_SAFE_INTEGER, limit)
        .map(row => ({
          ...toRow(row, openOrUndefined),
          readAt: row.read_at,
          dismissedAt: row.dismissed_at,
        }));
    },

    /** Ids among `ids` that are this profile's alerts. */
    /** When each of these alerts last changed (epoch ms), with its kind. */
    changedAt(ids: string[]): AlertOccurrence[] {
      if (ids.length === 0) return [];
      return db
        .prepare<
          string[],
          {
            id: string;
            changed_at: number;
            type: AlertType;
            dedupe_key: string;
          }
        >(
          `SELECT id, changed_at, type, dedupe_key FROM alerts
           WHERE profile_id = ? AND id IN (${ids.map(() => '?').join(', ')})`,
        )
        .all(profileId, ...ids)
        .map(row => ({
          id: row.id,
          changedAt: row.changed_at,
          type: row.type,
          dedupeKey: row.dedupe_key,
        }));
    },

    existing(ids: string[]): string[] {
      if (ids.length === 0) return [];
      return db
        .prepare<string[], { id: string }>(
          `SELECT id FROM alerts WHERE profile_id = ? AND id IN (${ids
            .map(() => '?')
            .join(', ')})`,
        )
        .all(profileId, ...ids)
        .map(row => row.id);
    },

    mark(
      userId: string,
      id: string,
      field: 'read_at' | 'dismissed_at',
      now: number,
    ) {
      db.prepare(
        `INSERT INTO alert_user_state (profile_id, alert_id, user_id, ${field})
         VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id, alert_id, user_id) DO UPDATE SET ${field} = excluded.${field}`,
      ).run(profileId, id, userId, now);
    },
  };
}

export type AlertRepository = ReturnType<typeof createAlertRepository>;

/**
 * Housekeeping across profiles, for the sweep job only. It reads no payloads
 * and touches nothing a person sees until it is gone anyway.
 */
export function createAlertHousekeeping(db: Database.Database) {
  return {
    /** Deletes alerts resolved before `before`, with their per-member state. */
    purgeResolved(before: number): number {
      return db
        .transaction(() => {
          db.prepare(
            `DELETE FROM alert_user_state WHERE (profile_id, alert_id) IN (
               SELECT profile_id, id FROM alerts
               WHERE state = 'resolved' AND resolved_at < ?)`,
          ).run(before);
          return db
            .prepare(
              `DELETE FROM alerts WHERE state = 'resolved' AND resolved_at < ?`,
            )
            .run(before).changes;
        })
        .immediate();
    },

    /**
     * Deletes the delivery log (W10 M3) of alerts that are gone, once it no
     * longer counts toward a phone's hourly cap, and everything older than
     * `before`. Not with the alert itself: a deleted alert's pushes still
     * count toward the cap for that hour.
     */
    purgeDeliveries(alertGoneBefore: number, before: number): number {
      return db
        .prepare(
          `DELETE FROM alert_deliveries
           WHERE created_at < ?
              OR (kind = 'alert' AND created_at < ? AND NOT EXISTS (
                SELECT 1 FROM alerts
                WHERE alerts.profile_id = alert_deliveries.profile_id
                  AND alerts.id = alert_deliveries.alert_id))`,
        )
        .run(before, alertGoneBefore).changes;
    },

    /**
     * Resolves open alerts of the given event types that opened before
     * `openedBefore`: an event stays in Needs you for a week at most.
     */
    expireEvents(
      types: readonly AlertType[],
      openedBefore: number,
      now: number,
    ): number {
      if (types.length === 0) return 0;
      return db
        .prepare(
          `UPDATE alerts SET state = 'resolved', resolved_at = ?
           WHERE state = 'open' AND opened_at < ?
             AND type IN (SELECT value FROM json_each(?))`,
        )
        .run(now, openedBefore, JSON.stringify(types)).changes;
    },

    /** Profiles that have open alerts. */
    profilesWithOpenAlerts(): string[] {
      return db
        .prepare<[], { profile_id: string }>(
          `SELECT DISTINCT profile_id FROM alerts WHERE state = 'open'`,
        )
        .all()
        .map(row => row.profile_id);
    },
  };
}

export type AlertHousekeeping = ReturnType<typeof createAlertHousekeeping>;
