// Delivery storage (W10 M3), scoped to one profile. A channel's server,
// device key and AES key are sealed together, bound to its profile, person
// and id; the delivery log holds states and our codes only, never text.
import type Database from 'better-sqlite3';

import type { AlertVault } from '#alerts/models';

import type { BarkConfig } from './bark';

export type ChannelState = 'pending' | 'active' | 'gone';

/** Sealed with the channel: where it sends, and where a tap opens. */
export type ChannelConfig = BarkConfig & {
  /** The Big Money address the person set it up from (a tap opens it). */
  appUrl: string;
};

export type ChannelRow = {
  id: string;
  userId: string;
  kind: 'bark';
  label: string;
  state: ChannelState;
  createdAt: number;
  lastSuccessAt: number | null;
};

export type DeliveryState =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'gone'
  | 'suppressed'
  | 'expired';

export type DeliveryRow = {
  id: string;
  channelId: string;
  alertId: string | null;
  kind: 'alert' | 'test';
  state: DeliveryState;
  attempts: number;
  errorCode: string | null;
  dueAt: number;
  createdAt: number;
  sentAt: number | null;
};

type StoredChannel = {
  id: string;
  user_id: string;
  label: string;
  state: ChannelState;
  created_at: number;
  last_success_at: number | null;
};

type StoredDelivery = {
  id: string;
  channel_id: string;
  alert_id: string | null;
  kind: 'alert' | 'test';
  state: DeliveryState;
  attempts: number;
  error_code: string | null;
  due_at: number;
  created_at: number;
  sent_at: number | null;
};

function toChannel(row: StoredChannel): ChannelRow {
  return {
    id: row.id,
    userId: row.user_id,
    kind: 'bark',
    label: row.label,
    state: row.state,
    createdAt: row.created_at,
    lastSuccessAt: row.last_success_at,
  };
}

function toDelivery(row: StoredDelivery): DeliveryRow {
  return {
    id: row.id,
    channelId: row.channel_id,
    alertId: row.alert_id,
    kind: row.kind,
    state: row.state,
    attempts: row.attempts,
    errorCode: row.error_code,
    dueAt: row.due_at,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}

function readConfig(raw: unknown): ChannelConfig {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-channel-config-invalid');
  }
  const fields = new Map<string, unknown>(Object.entries(raw));
  const field = (name: string) => fields.get(name);
  const server = field('server');
  const deviceKey = field('deviceKey');
  const key = field('key');
  const appUrl = field('appUrl');
  if (
    typeof server !== 'string' ||
    typeof deviceKey !== 'string' ||
    typeof key !== 'string' ||
    typeof appUrl !== 'string'
  ) {
    throw new Error('alert-channel-config-invalid');
  }
  return { server, deviceKey, key, appUrl };
}

const CHANNEL = `id, user_id, label, state, created_at, last_success_at`;
const DELIVERY = `id, channel_id, alert_id, kind, state, attempts, error_code,
  due_at, created_at, sent_at`;

export function createDeliveryRepository(
  db: Database.Database,
  vault: AlertVault,
  profileId: string,
) {
  function context(userId: string, channelId: string) {
    return `alert-channel:${profileId}:${userId}:${channelId}`;
  }

  return {
    transaction<T>(operation: () => T): T {
      return db.transaction(operation).immediate();
    },

    insertChannel(
      channel: { id: string; userId: string; label: string },
      config: ChannelConfig,
      now: number,
    ) {
      db.prepare(
        `INSERT INTO alert_channels
           (id, profile_id, user_id, kind, label, config, state, created_at, updated_at)
         VALUES (?, ?, ?, 'bark', ?, ?, 'pending', ?, ?)`,
      ).run(
        channel.id,
        profileId,
        channel.userId,
        channel.label,
        vault.seal(config, context(channel.userId, channel.id)),
        now,
        now,
      );
    },

    /** One of this person's channels in this profile. */
    channel(userId: string, id: string): ChannelRow | null {
      const row = db
        .prepare<[string, string, string], StoredChannel>(
          `SELECT ${CHANNEL} FROM alert_channels
           WHERE profile_id = ? AND user_id = ? AND id = ?`,
        )
        .get(profileId, userId, id);
      return row ? toChannel(row) : null;
    },

    /** Whether this person is still an enabled member of the profile. */
    isMember(userId: string): boolean {
      return (
        db
          .prepare<[string, string], { one: number }>(
            `SELECT 1 AS one FROM profile_members
             JOIN users ON users.id = profile_members.user_id AND users.enabled = 1
             WHERE profile_members.profile_id = ? AND profile_members.user_id = ?`,
          )
          .get(profileId, userId) !== undefined
      );
    },

    /**
     * Whether this person owns the server. Not the ADMIN role: the owner can
     * give that to others.
     */
    isServerOwner(userId: string): boolean {
      return (
        db
          .prepare<[string], { one: number }>(
            'SELECT 1 AS one FROM users WHERE id = ? AND owner = 1 AND enabled = 1',
          )
          .get(userId) !== undefined
      );
    },

    /** A channel of this profile, whoever's it is (for the delivery job). */
    channelById(id: string): ChannelRow | null {
      const row = db
        .prepare<[string, string], StoredChannel>(
          `SELECT ${CHANNEL} FROM alert_channels WHERE profile_id = ? AND id = ?`,
        )
        .get(profileId, id);
      return row ? toChannel(row) : null;
    },

    config(channel: ChannelRow): ChannelConfig {
      const row = db
        .prepare<[string, string], { config: string }>(
          `SELECT config FROM alert_channels WHERE profile_id = ? AND id = ?`,
        )
        .get(profileId, channel.id);
      if (!row) throw new Error('alert-channel-missing');
      return readConfig(
        vault.open(row.config, context(channel.userId, channel.id)),
      );
    },

    saveConfig(channel: ChannelRow, config: ChannelConfig, now: number) {
      db.prepare(
        `UPDATE alert_channels SET config = ?, updated_at = ?
         WHERE profile_id = ? AND id = ?`,
      ).run(
        vault.seal(config, context(channel.userId, channel.id)),
        now,
        profileId,
        channel.id,
      );
    },

    setState(id: string, state: ChannelState, now: number) {
      db.prepare(
        `UPDATE alert_channels SET state = ?, updated_at = ?
         WHERE profile_id = ? AND id = ?`,
      ).run(state, now, profileId, id);
    },

    markSuccess(id: string, now: number) {
      db.prepare(
        `UPDATE alert_channels SET last_success_at = ?, updated_at = ?
         WHERE profile_id = ? AND id = ?`,
      ).run(now, now, profileId, id);
    },

    removeChannel(userId: string, id: string): boolean {
      return (
        db
          .prepare(
            `DELETE FROM alert_channels WHERE profile_id = ? AND user_id = ? AND id = ?`,
          )
          .run(profileId, userId, id).changes > 0
      );
    },

    channelsOf(userId: string): ChannelRow[] {
      return db
        .prepare<[string, string], StoredChannel>(
          `SELECT ${CHANNEL} FROM alert_channels
           WHERE profile_id = ? AND user_id = ? ORDER BY created_at`,
        )
        .all(profileId, userId)
        .map(toChannel);
    },

    /** Every channel of the profile, for its stopped-phone alerts. */
    profileChannels(): ChannelRow[] {
      return db
        .prepare<[string], StoredChannel>(
          `SELECT ${CHANNEL} FROM alert_channels WHERE profile_id = ?`,
        )
        .all(profileId)
        .map(toChannel);
    },

    /** Working channels of the profile's enabled members. */
    memberChannels(): ChannelRow[] {
      return db
        .prepare<[string, string], StoredChannel>(
          `SELECT ${CHANNEL.split(', ')
            .map(column => `alert_channels.${column}`)
            .join(', ')}
           FROM alert_channels
           JOIN profile_members ON profile_members.profile_id = ?
             AND profile_members.user_id = alert_channels.user_id
           JOIN users ON users.id = alert_channels.user_id AND users.enabled = 1
           WHERE alert_channels.profile_id = ? AND alert_channels.state = 'active'`,
        )
        .all(profileId, profileId)
        .map(toChannel);
    },

    /** Queues one push; a second for the same occurrence is ignored. */
    queue(delivery: {
      id: string;
      channelId: string;
      alertId: string | null;
      occurrence: string;
      kind: 'alert' | 'test';
      dueAt: number;
      now: number;
    }): boolean {
      return (
        db
          .prepare(
            `INSERT OR IGNORE INTO alert_deliveries
               (id, profile_id, channel_id, alert_id, occurrence, kind, state, due_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
          )
          .run(
            delivery.id,
            profileId,
            delivery.channelId,
            delivery.alertId,
            delivery.occurrence,
            delivery.kind,
            delivery.dueAt,
            delivery.now,
          ).changes > 0
      );
    },

    due(channelId: string, now: number): DeliveryRow[] {
      return db
        .prepare<[string, string, number], StoredDelivery>(
          `SELECT ${DELIVERY} FROM alert_deliveries
           WHERE profile_id = ? AND channel_id = ? AND state = 'queued'
             AND kind = 'alert' AND due_at <= ?
           ORDER BY created_at, rowid`,
        )
        .all(profileId, channelId, now)
        .map(toDelivery);
    },

    /**
     * Ends every alert push waiting on the channel. One a run is sending
     * right now is left to that run, unless its claim is older than
     * `staleBefore`.
     */
    closeQueue(
      channelId: string,
      outcome: { state: DeliveryState; errorCode?: string | null },
      staleBefore: number,
    ) {
      db.prepare(
        `UPDATE alert_deliveries SET state = ?, error_code = ?,
           claim_id = NULL, claimed_at = NULL
         WHERE profile_id = ? AND channel_id = ? AND kind = 'alert'
           AND (state = 'queued' OR (state = 'sending' AND claimed_at <= ?))`,
      ).run(
        outcome.state,
        outcome.errorCode ?? null,
        profileId,
        channelId,
        staleBefore,
      );
    },

    /**
     * Puts back what a run claimed but never finished (it crashed, or timed
     * out) once the claim is as old as `before`.
     */
    releaseStale(channelId: string, before: number) {
      db.prepare(
        `UPDATE alert_deliveries SET state = 'queued', claim_id = NULL, claimed_at = NULL
         WHERE profile_id = ? AND channel_id = ? AND state = 'sending' AND claimed_at <= ?`,
      ).run(profileId, channelId, before);
    },

    /** Pushes being sent now by a run, each counted as one toward the cap. */
    inFlight(channelId: string): number {
      const row = db
        .prepare<[string, string], { n: number }>(
          `SELECT COUNT(*) AS n FROM alert_deliveries
           WHERE profile_id = ? AND channel_id = ? AND state = 'sending'`,
        )
        .get(profileId, channelId);
      return row?.n ?? 0;
    },

    /** Marks queued rows as this run's; only rows still queued are taken. */
    claim(ids: string[], claimId: string, at: number): number {
      const statement = db.prepare(
        `UPDATE alert_deliveries SET state = 'sending', claim_id = ?, claimed_at = ?
         WHERE profile_id = ? AND id = ? AND state = 'queued'`,
      );
      let claimed = 0;
      for (const id of ids) {
        claimed += statement.run(claimId, at, profileId, id).changes;
      }
      return claimed;
    },

    /** The earliest alert push still waiting, if any. */
    nextDue(channelId: string, staleAfterMs: number): number | null {
      const row = db
        .prepare<[number, string, string], { due: number | null }>(
          `SELECT MIN(CASE state WHEN 'queued' THEN due_at ELSE claimed_at + ? END) AS due
           FROM alert_deliveries
           WHERE profile_id = ? AND channel_id = ? AND kind = 'alert'
             AND state IN ('queued', 'sending')`,
        )
        .get(staleAfterMs, profileId, channelId);
      return row?.due ?? null;
    },

    /**
     * Alert pushes sent since `since` (a summary counts once), oldest first.
     * A test push the person asked for does not count.
     */
    pushesSince(channelId: string, since: number): number[] {
      return db
        .prepare<[string, string, number], { sent_at: number }>(
          `SELECT MIN(sent_at) AS sent_at FROM alert_deliveries
           WHERE profile_id = ? AND channel_id = ? AND state = 'sent'
             AND kind = 'alert' AND sent_at > ? AND push_id IS NOT NULL
           GROUP BY push_id ORDER BY sent_at`,
        )
        .all(profileId, channelId, since)
        .map(row => row.sent_at);
    },

    /**
     * Ends these rows if `claimId` still holds them (null: rows no run has
     * claimed), and answers how many it ended. A run whose claim went stale
     * and was taken over changes nothing.
     */
    finish(
      ids: string[],
      claimId: string | null,
      outcome: {
        state: DeliveryState;
        errorCode?: string | null;
        pushId?: string | null;
        sentAt?: number | null;
        attempted?: boolean;
      },
    ): number {
      const statement = db.prepare(
        `UPDATE alert_deliveries SET state = ?, error_code = ?, push_id = ?,
           sent_at = ?, attempts = attempts + ?, claim_id = NULL, claimed_at = NULL
         WHERE profile_id = ? AND id = ? AND claim_id IS ?
           AND state IN ('queued', 'sending')`,
      );
      let finished = 0;
      for (const id of ids) {
        finished += statement.run(
          outcome.state,
          outcome.errorCode ?? null,
          outcome.pushId ?? null,
          outcome.sentAt ?? null,
          outcome.attempted ? 1 : 0,
          profileId,
          id,
          claimId,
        ).changes;
      }
      return finished;
    },

    /**
     * A failed attempt that will be tried again: queued again, if `claimId`
     * still holds the rows. Answers how many it held.
     */
    attempted(ids: string[], claimId: string, errorCode: string): number {
      const statement = db.prepare(
        `UPDATE alert_deliveries SET attempts = attempts + 1, error_code = ?,
           state = 'queued', claim_id = NULL, claimed_at = NULL
         WHERE profile_id = ? AND id = ? AND claim_id = ?`,
      );
      let held = 0;
      for (const id of ids) {
        held += statement.run(errorCode, profileId, id, claimId).changes;
      }
      return held;
    },

    /** Rows a run claimed and did not try: queued again, unchanged. */
    unclaim(ids: string[], claimId: string) {
      const statement = db.prepare(
        `UPDATE alert_deliveries SET state = 'queued', claim_id = NULL, claimed_at = NULL
         WHERE profile_id = ? AND id = ? AND claim_id = ?`,
      );
      for (const id of ids) statement.run(profileId, id, claimId);
    },

    postpone(ids: string[], dueAt: number) {
      const statement = db.prepare(
        `UPDATE alert_deliveries SET due_at = ? WHERE profile_id = ? AND id = ?`,
      );
      for (const id of ids) statement.run(dueAt, profileId, id);
    },

    lastDelivery(channelId: string): DeliveryRow | null {
      const row = db
        .prepare<[string, string], StoredDelivery>(
          `SELECT ${DELIVERY} FROM alert_deliveries
           WHERE profile_id = ? AND channel_id = ? AND state NOT IN ('queued', 'sending')
           ORDER BY COALESCE(sent_at, created_at) DESC, rowid DESC LIMIT 1`,
        )
        .get(profileId, channelId);
      return row ? toDelivery(row) : null;
    },

    /** Test pushes past the newest few are not kept. */
    pruneTests(channelId: string, keep: number) {
      db.prepare(
        `DELETE FROM alert_deliveries
         WHERE profile_id = ? AND channel_id = ? AND kind = 'test' AND id NOT IN (
           SELECT id FROM alert_deliveries
           WHERE profile_id = ? AND channel_id = ? AND kind = 'test'
           ORDER BY created_at DESC LIMIT ?)`,
      ).run(profileId, channelId, profileId, channelId, keep);
    },
  };
}

export type DeliveryRepository = ReturnType<typeof createDeliveryRepository>;
