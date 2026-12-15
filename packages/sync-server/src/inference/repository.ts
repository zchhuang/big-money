// The model layer's storage, scoped to one profile: its settings, its sealed
// Gemini key and one usage row per call.
import type Database from 'better-sqlite3';

import type { ProfileSecrets } from '#profiles/secrets';

import type {
  GeminiTier,
  InferenceSettings,
  Provenance,
  ProviderId,
} from './models';

export const GEMINI_KEY_SECRET = 'inference_geminiKey';

type SettingsRow = {
  enabled: number;
  provider: ProviderId;
  gemini_tier: GeminiTier;
  gemini_model: string;
  local_address: string | null;
  local_model: string | null;
  daily_cap: number;
};

export function createInferenceRepository(
  db: Database.Database,
  secrets: ProfileSecrets,
  profileId: string,
  /** Who is asking: the session's user, or a job's person. */
  callerId: string,
) {
  function countOn(day: string) {
    return (
      db
        .prepare<[string, string], { count: number }>(
          'SELECT count(*) AS count FROM inference_usage WHERE profile_id = ? AND day = ?',
        )
        .get(profileId, day)?.count ?? 0
    );
  }

  return {
    /** Runs `fn` in one write transaction, taking the lock before reading. */
    transaction<T>(fn: () => T): T {
      return db.transaction(fn).immediate();
    },

    settings(): InferenceSettings | null {
      const row = db
        .prepare<[string], SettingsRow>(
          `SELECT enabled, provider, gemini_tier, gemini_model, local_address,
                  local_model, daily_cap
           FROM inference_settings WHERE profile_id = ?`,
        )
        .get(profileId);
      return row
        ? {
            enabled: row.enabled === 1,
            provider: row.provider,
            geminiTier: row.gemini_tier,
            geminiModel: row.gemini_model,
            localAddress: row.local_address,
            localModel: row.local_model,
            dailyCap: row.daily_cap,
          }
        : null;
    },

    saveSettings(settings: InferenceSettings, now: number) {
      db.prepare(
        `INSERT OR REPLACE INTO inference_settings
           (profile_id, enabled, provider, gemini_tier, gemini_model,
            local_address, local_model, daily_cap, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        profileId,
        settings.enabled ? 1 : 0,
        settings.provider,
        settings.geminiTier,
        settings.geminiModel,
        settings.localAddress,
        settings.localModel,
        settings.dailyCap,
        now,
      );
    },

    geminiKey(): string | null {
      return secrets.get(profileId, GEMINI_KEY_SECRET);
    },

    /** Whether a key is stored, without opening it. */
    hasGeminiKey(): boolean {
      return (
        db
          .prepare(
            'SELECT 1 FROM profile_secrets WHERE profile_id = ? AND name = ?',
          )
          .get(profileId, GEMINI_KEY_SECRET) !== undefined
      );
    },

    saveGeminiKey(key: string | null) {
      if (key === null) secrets.reset(profileId, GEMINI_KEY_SECRET);
      else secrets.set(profileId, GEMINI_KEY_SECRET, key);
    },

    /**
     * Takes one of today's calls, or returns null when `cap` are taken.
     * Counting and taking are one write transaction, so calls running at
     * once, in this process or another, never pass the cap together.
     */
    reserveCall(
      call: Provenance & { items: number },
      cap: number,
      at: number,
      day: string,
    ): number | null {
      return db
        .transaction(() => {
          if (countOn(day) >= cap) return null;
          const { lastInsertRowid } = db
            .prepare(
              `INSERT INTO inference_usage
                 (profile_id, at, day, task, task_version, provider, model,
                  items, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'started')`,
            )
            .run(
              profileId,
              at,
              day,
              call.task,
              call.version,
              call.provider,
              call.model,
              call.items,
            );
          return Number(lastInsertRowid);
        })
        .immediate();
    },

    /** `status` is `ok` or one of our own reasons, never the provider's. */
    finishCall(
      id: number,
      outcome: { status: string; inputTokens: number; outputTokens: number },
    ) {
      db.prepare(
        `UPDATE inference_usage
         SET status = ?, input_tokens = ?, output_tokens = ?
         WHERE id = ? AND profile_id = ?`,
      ).run(
        outcome.status,
        outcome.inputTokens,
        outcome.outputTokens,
        id,
        profileId,
      );
    },

    /** Calls on `day` (YYYY-MM-DD) and in its month. */
    usage(day: string): { today: number; month: number } {
      const month =
        db
          .prepare<[string, string, string], { count: number }>(
            `SELECT count(*) AS count FROM inference_usage
             WHERE profile_id = ? AND day >= ? AND day <= ?`,
          )
          .get(profileId, `${day.slice(0, 7)}-01`, day)?.count ?? 0;
      return { today: countOn(day), month };
    },

    /**
     * Whether the caller is the server's owner, in their personal profile.
     * Both matter: a profile may one day have members besides its owner.
     */
    isServerOwners(): boolean {
      return (
        db
          .prepare(
            `SELECT 1 FROM profiles
             JOIN users ON users.id = profiles.personal_user_id
             WHERE profiles.id = ? AND users.id = ? AND users.owner = 1 AND users.enabled = 1`,
          )
          .get(profileId, callerId) !== undefined
      );
    },
  };
}

export type InferenceRepository = ReturnType<typeof createInferenceRepository>;
