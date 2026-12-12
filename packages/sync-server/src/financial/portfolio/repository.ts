import type Database from 'better-sqlite3';

import type { Source, Vault } from '#financial/models';
import { financialContext } from '#financial/repository';

import type { Activity, HoldingSnapshot, Position, Security } from './models';

type SnapshotRow = {
  id: string;
  account_id: string;
  provider: string;
  connection_id: string;
  version: number;
  confirmed_version: number;
  observed_at: string;
  digest: string;
  payload: string;
};
type AliasRow = { id: string; version: number; digest: string };

// SQL, encryption and profile scoping for portfolio records. The portfolio
// service owns every decision; callers run it inside the financial
// repository's transaction.
export function createPortfolioRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  function seal(value: unknown, ...parts: (string | number)[]) {
    return vault.seal(value, financialContext(profileId, ...parts));
  }
  function open<T>(ciphertext: string, ...parts: (string | number)[]): T {
    // Only this repository writes these authenticated, encrypted typed records.
    return vault.open(ciphertext, financialContext(profileId, ...parts)) as T;
  }
  function snapshotValue(row: SnapshotRow): HoldingSnapshot {
    return {
      id: row.id,
      accountId: row.account_id,
      source: { provider: row.provider, connectionId: row.connection_id },
      version: row.version,
      observedAt: row.observed_at,
      positions: open<Position[]>(row.payload, 'holdings', row.id),
    };
  }
  return {
    securityAlias(source: Source, externalId: string): AliasRow | undefined {
      return db
        .prepare<unknown[], AliasRow>(
          'SELECT security_id AS id,version,digest FROM portfolio_security_sources WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
        )
        .get(profileId, source.provider, source.connectionId, externalId);
    },
    writeSecurity(
      source: Source,
      externalId: string,
      security: Security,
      version: number,
      digest: string,
    ) {
      db.prepare(
        'INSERT INTO portfolio_securities(profile_id,id,payload) VALUES (?,?,?) ON CONFLICT(profile_id,id) DO UPDATE SET payload=excluded.payload',
      ).run(profileId, security.id, seal(security, 'security', security.id));
      db.prepare(
        `INSERT INTO portfolio_security_sources(profile_id,provider,connection_id,external_id,security_id,version,digest)
         VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(profile_id,provider,connection_id,external_id) DO UPDATE SET version=excluded.version,digest=excluded.digest`,
      ).run(
        profileId,
        source.provider,
        source.connectionId,
        externalId,
        security.id,
        version,
        digest,
      );
    },
    confirmSecurity(source: Source, externalId: string, version: number) {
      db.prepare(
        'UPDATE portfolio_security_sources SET version=MAX(version,?) WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
      ).run(
        version,
        profileId,
        source.provider,
        source.connectionId,
        externalId,
      );
    },
    securities(): Security[] {
      return db
        .prepare<unknown[], { id: string; payload: string }>(
          'SELECT id,payload FROM portfolio_securities WHERE profile_id=? ORDER BY rowid',
        )
        .all(profileId)
        .map(row => open<Security>(row.payload, 'security', row.id));
    },
    // The latest snapshot one source gave for one account.
    latestSnapshot(accountId: string, source: Source) {
      const row = db
        .prepare<unknown[], SnapshotRow>(
          `SELECT * FROM portfolio_holding_snapshots
           WHERE profile_id=? AND account_id=? AND provider=? AND connection_id=?
           ORDER BY confirmed_version DESC, rowid DESC LIMIT 1`,
        )
        .get(profileId, accountId, source.provider, source.connectionId);
      return (
        row && {
          id: row.id,
          version: row.confirmed_version,
          digest: row.digest,
        }
      );
    },
    confirmSnapshot(id: string, version: number) {
      db.prepare(
        'UPDATE portfolio_holding_snapshots SET confirmed_version=MAX(confirmed_version,?) WHERE profile_id=? AND id=?',
      ).run(version, profileId, id);
    },
    insertSnapshot(snapshot: HoldingSnapshot, source: Source, digest: string) {
      db.prepare(
        'INSERT INTO portfolio_holding_snapshots(profile_id,id,account_id,provider,connection_id,version,confirmed_version,observed_at,digest,payload) VALUES (?,?,?,?,?,?,?,?,?,?)',
      ).run(
        profileId,
        snapshot.id,
        snapshot.accountId,
        source.provider,
        source.connectionId,
        snapshot.version,
        snapshot.version,
        snapshot.observedAt,
        digest,
        seal(snapshot.positions, 'holdings', snapshot.id),
      );
    },
    // Oldest first.
    snapshots(accountId: string): HoldingSnapshot[] {
      return db
        .prepare<unknown[], SnapshotRow>(
          `SELECT * FROM portfolio_holding_snapshots WHERE profile_id=? AND account_id=?
           ORDER BY observed_at, version, rowid`,
        )
        .all(profileId, accountId)
        .map(snapshotValue);
    },
    activityAlias(source: Source, externalId: string): AliasRow | undefined {
      return db
        .prepare<unknown[], AliasRow>(
          'SELECT activity_id AS id,version,digest FROM portfolio_activity_sources WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
        )
        .get(profileId, source.provider, source.connectionId, externalId);
    },
    writeActivity(
      source: Source,
      externalId: string,
      activity: Activity,
      digest: string,
    ) {
      db.prepare(
        `INSERT INTO portfolio_activity(profile_id,id,account_id,date,payload) VALUES (?,?,?,?,?)
         ON CONFLICT(profile_id,id) DO UPDATE SET date=excluded.date,payload=excluded.payload`,
      ).run(
        profileId,
        activity.id,
        activity.accountId,
        activity.date,
        seal(activity, 'activity', activity.id),
      );
      db.prepare(
        `INSERT INTO portfolio_activity_sources(profile_id,provider,connection_id,external_id,activity_id,version,digest)
         VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(profile_id,provider,connection_id,external_id) DO UPDATE SET version=excluded.version,digest=excluded.digest`,
      ).run(
        profileId,
        source.provider,
        source.connectionId,
        externalId,
        activity.id,
        activity.version,
        digest,
      );
    },
    confirmActivity(source: Source, externalId: string, version: number) {
      db.prepare(
        'UPDATE portfolio_activity_sources SET version=MAX(version,?) WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
      ).run(
        version,
        profileId,
        source.provider,
        source.connectionId,
        externalId,
      );
    },
    // By date, then in the order first received.
    activity(accountId: string): Activity[] {
      return db
        .prepare<unknown[], { id: string; payload: string }>(
          'SELECT id,payload FROM portfolio_activity WHERE profile_id=? AND account_id=? ORDER BY date, rowid',
        )
        .all(profileId, accountId)
        .map(row => open<Activity>(row.payload, 'activity', row.id));
    },
  };
}
export type PortfolioRepository = ReturnType<typeof createPortfolioRepository>;
