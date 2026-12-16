import { getAccountDb } from '#account-db';

import type { ReadKey } from './models';

type ReadKeyRow = {
  id: string;
  name: string;
  created_at: number;
  last_used_at: number | null;
};

function toReadKey(row: ReadKeyRow): ReadKey {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

// SQL for read keys only. The service owns the rules.
export function createReadKeyRepository() {
  const db = getAccountDb();
  return {
    atomic<T>(operation: () => T): T {
      return db.transaction(operation);
    },
    list(userId: string): ReadKey[] {
      return db
        .all(
          'SELECT id, name, created_at, last_used_at FROM read_keys WHERE user_id = ? ORDER BY created_at, id',
          [userId],
        )
        .map(toReadKey);
    },
    insert(userId: string, key: ReadKey, tokenHash: string) {
      db.mutate(
        'INSERT INTO read_keys (id, user_id, name, token_hash, created_at) VALUES (?, ?, ?, ?, ?)',
        [key.id, userId, key.name, tokenHash, key.createdAt],
      );
    },
    remove(userId: string, id: string): boolean {
      return (
        db.mutate('DELETE FROM read_keys WHERE id = ? AND user_id = ?', [
          id,
          userId,
        ]).changes === 1
      );
    },
    removeAll(userId: string) {
      db.mutate('DELETE FROM read_keys WHERE user_id = ?', [userId]);
    },
    // Finds the key's person only while their account is enabled.
    find(
      tokenHash: string,
    ): { id: string; userId: string; lastUsedAt: number | null } | undefined {
      const row = db.first(
        `SELECT read_keys.id, read_keys.user_id, read_keys.last_used_at
         FROM read_keys JOIN users ON users.id = read_keys.user_id
         WHERE read_keys.token_hash = ? AND users.enabled = 1`,
        [tokenHash],
      );
      return row
        ? { id: row.id, userId: row.user_id, lastUsedAt: row.last_used_at }
        : undefined;
    },
    touch(id: string, at: number) {
      db.mutate('UPDATE read_keys SET last_used_at = ? WHERE id = ?', [at, id]);
    },
  };
}
