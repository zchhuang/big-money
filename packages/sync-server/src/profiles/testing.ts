import type Database from 'better-sqlite3';

import { createProfileSchema } from './schema';

// For tests on an in-memory database: the parts of the account database that
// profiles reference (users, files), and the profile tables.
export function createOwnerTables(db: Database.Database) {
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE files(id TEXT PRIMARY KEY, owner TEXT, deleted INTEGER NOT NULL DEFAULT 0);
  `);
  createProfileSchema(db);
}

// A person with a personal profile, and the budgets they own.
export function addPerson(
  db: Database.Database,
  userId: string,
  profileId: string,
  budgets: string[] = [],
) {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO users(id) VALUES (?)').run(userId);
  db.prepare(
    'INSERT INTO profiles(id, personal_user_id, created_at) VALUES (?, ?, ?)',
  ).run(profileId, userId, now);
  db.prepare(
    "INSERT INTO profile_members(profile_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)",
  ).run(profileId, userId, now);
  for (const fileId of budgets) {
    db.prepare('INSERT INTO files(id, owner) VALUES (?, ?)').run(
      fileId,
      userId,
    );
  }
}
