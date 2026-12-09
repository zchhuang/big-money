import { getAccountDb } from '../src/account-db';

// Sign-up is closed once the server has an owner: later accounts need a
// single-use invite. Only a SHA-256 hash of each invite token is stored.
export async function up() {
  const db = getAccountDb();
  db.transaction(() => {
    db.exec(`
      CREATE TABLE invites (
        token_hash TEXT PRIMARY KEY,
        -- Null for an operator's invite. Deleting the creator deletes their
        -- invites, so one never turns into an operator's invite.
        created_by TEXT REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER,
        used_by TEXT REFERENCES users(id) ON DELETE SET NULL
      );
    `);
  });
}

export async function down() {
  const db = getAccountDb();
  db.transaction(() => {
    db.exec('DROP TABLE invites;');
  });
}
