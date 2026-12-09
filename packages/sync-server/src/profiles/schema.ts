import type Database from 'better-sqlite3';

// personal_user_id is set only on a person's personal profile, so the UNIQUE
// constraint allows exactly one per person. Deleting the person deletes that
// profile, and with it everything the profile owns.
export function createProfileSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      personal_user_id TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_members (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner')),
      created_at TEXT NOT NULL,
      PRIMARY KEY (profile_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS profile_members_user ON profile_members(user_id);
  `);
}

export function dropProfileSchema(db: Database.Database) {
  db.exec('DROP TABLE profile_members; DROP TABLE profiles;');
}
