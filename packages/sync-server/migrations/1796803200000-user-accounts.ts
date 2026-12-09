import { getAccountDb } from '../src/account-db';

// Big Money accounts: one email and argon2id hash per user. Sessions now
// store a hash of their token, so every existing session ends here.
export async function up() {
  const db = getAccountDb();
  db.transaction(() => {
    db.exec(`
      CREATE TABLE user_credentials (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      DELETE FROM sessions;
    `);
  });
}

export async function down() {
  const db = getAccountDb();
  db.transaction(() => {
    db.exec('DROP TABLE user_credentials; DELETE FROM sessions;');
  });
}
