import { getAccountDb } from '../src/account-db';

// Read-only keys a person makes for an assistant or a script. Apart from
// sessions on purpose: code that looks up a session never finds one, so a key
// opens only what src/read-keys/models.ts lists. Only a SHA-256 hash is kept.
export async function up() {
  const db = getAccountDb();
  db.transaction(() => {
    db.exec(`
      CREATE TABLE read_keys (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
      CREATE INDEX read_keys_user ON read_keys (user_id);
    `);
  });
}

export async function down() {
  const db = getAccountDb();
  db.transaction(() => {
    db.exec('DROP TABLE read_keys;');
  });
}
