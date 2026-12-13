import type Database from 'better-sqlite3';

import type { ProfileMembership, ProfileRole } from './models';

// The one rule for which profiles hold a budget, shared by the middleware, the
// financial repository and owner changes: a subquery of profile ids, taking
// the file id as its one parameter, deleted or not. W6.1: a budget belongs to
// its owner's personal profile. W6.2 replaces this with an explicit
// files.profile_id.
export const BUDGET_HOLDERS_SQL = `SELECT profiles.id FROM files
  JOIN profiles ON profiles.personal_user_id = files.owner WHERE files.id = ?`;

// Whether the profile holds the budget and it is not deleted.
export function profileHoldsBudget(
  db: Database.Database,
  profileId: string,
  fileId: string,
): boolean {
  return !!db
    .prepare(
      `SELECT 1 FROM files WHERE id = ? AND deleted = 0
         AND ? IN (${BUDGET_HOLDERS_SQL})`,
    )
    .get(fileId, profileId, fileId);
}

// SQL only. The service decides when a profile is created and who may use it.
export function createProfileRepository(db: Database.Database) {
  return {
    transaction<T>(action: () => T): T {
      return db.transaction(action)();
    },
    userExists(userId: string): boolean {
      return !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId);
    },
    /**
     * The personal profile of the server's owner (the first person signed
     * up). An owner with an account comes first; the unnamed user from
     * shared-password days counts only when no such owner has a personal
     * profile: then it is the owner still signing in with that password, not
     * a leftover placeholder beside a real account. Among equals, the oldest
     * personal profile, so the choice is the same on every run.
     */
    serverOwnerProfile(): { id: string; hasAccount: boolean } | undefined {
      // A NULL user name is as unnamed as an empty one.
      const row = db
        .prepare<[], { id: string; unnamed: number }>(
          `SELECT profiles.id, COALESCE(users.user_name, '') = '' AS unnamed
             FROM profiles
             JOIN users ON users.id = profiles.personal_user_id
           WHERE users.owner = 1
           ORDER BY unnamed, profiles.created_at, profiles.rowid
           LIMIT 1`,
        )
        .get();
      return row && { id: row.id, hasAccount: row.unnamed === 0 };
    },
    serverOwnerProfileId(): string | undefined {
      return this.serverOwnerProfile()?.id;
    },
    personalProfileId(userId: string): string | undefined {
      return db
        .prepare<[string], { id: string }>(
          'SELECT id FROM profiles WHERE personal_user_id = ?',
        )
        .get(userId)?.id;
    },
    insertPersonalProfile(profileId: string, userId: string, now: string) {
      db.prepare(
        'INSERT INTO profiles (id, personal_user_id, created_at) VALUES (?, ?, ?)',
      ).run(profileId, userId, now);
      db.prepare(
        "INSERT INTO profile_members (profile_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)",
      ).run(profileId, userId, now);
    },
    membership(
      profileId: string,
      userId: string,
    ): ProfileMembership | undefined {
      const row = db
        .prepare<[string, string], { role: ProfileRole }>(
          `SELECT profile_members.role FROM profile_members
           JOIN users ON users.id = profile_members.user_id
           WHERE profile_members.profile_id = ? AND profile_members.user_id = ? AND users.enabled = 1`,
        )
        .get(profileId, userId);
      return row ? { profileId, role: row.role } : undefined;
    },
    hasEnabledOwner(profileId: string): boolean {
      return !!db
        .prepare(
          `SELECT 1 FROM profile_members JOIN users ON users.id = profile_members.user_id
           WHERE profile_members.profile_id = ? AND profile_members.role = 'owner' AND users.enabled = 1`,
        )
        .get(profileId);
    },
    userIdsWithoutPersonalProfile(): string[] {
      return db
        .prepare<[], { id: string }>(
          'SELECT id FROM users WHERE id NOT IN (SELECT personal_user_id FROM profiles WHERE personal_user_id IS NOT NULL) ORDER BY id',
        )
        .all()
        .map(row => row.id);
    },
    holdsBudget(profileId: string, fileId: string): boolean {
      return profileHoldsBudget(db, profileId, fileId);
    },
  };
}
export type ProfileRepository = ReturnType<typeof createProfileRepository>;
