import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';

import { createAlertHousekeeping, createAlertStore } from '#alerts/index';
import { EVENT_OPEN_MS, EVENT_TYPES } from '#alerts/models';
import { addAlertTables } from '#alerts/schema';
import { RESOLVED_KEPT_MS } from '#alerts/service';
import { createVault } from '#plaid/vault';
import { createProfileSchema } from '#profiles/schema';

import { backupKeyChanged } from './backup-key-changed';

const DAY = 86_400_000;
const CHANGED = Date.parse('2026-11-03T12:00:00.000Z');

let db: Database.Database;
beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY)');
  createProfileSchema(db);
  addAlertTables(db);
  db.prepare('INSERT INTO profiles (id, created_at) VALUES (?, ?)').run(
    'owner',
    '2026-11-01',
  );
});
afterEach(() => db.close());

function rows() {
  return db
    .prepare<[], { state: string }>(
      "SELECT state FROM alerts WHERE type = 'backup.key-changed'",
    )
    .all()
    .map(row => row.state);
}

describe('the backup key changed alert', () => {
  it('opens once, expires, is purged, and never opens again', () => {
    const alerts = createAlertStore(db, createVault(randomBytes(32)), 'owner');
    const housekeeping = createAlertHousekeeping(db);
    const changedAt = new Date(CHANGED).toISOString();
    const seen: string[] = [];
    // An evaluation and a sweep every day, as the hourly sweep would, for
    // well past the week it stays open and the 30 days it is then kept.
    for (let day = 0; day <= 120; day++) {
      const now = CHANGED + day * DAY + 60_000;
      alerts.applyEvents(backupKeyChanged(changedAt, now), now);
      housekeeping.purgeResolved(now - RESOLVED_KEPT_MS);
      housekeeping.expireEvents(EVENT_TYPES, now - EVENT_OPEN_MS, now);
      const state = rows().join(',') || 'none';
      if (seen.at(-1) !== state) seen.push(state);
    }
    expect(seen).toEqual(['open', 'resolved', 'none']);
  });

  it('is not reported once the change is older than the event window', () => {
    const changedAt = new Date(CHANGED).toISOString();
    expect(
      backupKeyChanged(changedAt, CHANGED + EVENT_OPEN_MS - 1).current,
    ).toHaveLength(1);
    expect(
      backupKeyChanged(changedAt, CHANGED + EVENT_OPEN_MS).current,
    ).toEqual([]);
    expect(backupKeyChanged(null, CHANGED).current).toEqual([]);
  });
});
