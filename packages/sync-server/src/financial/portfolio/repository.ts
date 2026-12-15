import type Database from 'better-sqlite3';

import type { Source, Vault } from '#financial/models';
import { financialContext } from '#financial/repository';

import type {
  Activity,
  ActivityCoverage,
  DailyClose,
  HoldingSnapshot,
  Position,
  Price,
  Security,
} from './models';

type SnapshotRow = {
  id: string;
  account_id: string;
  provider: string;
  connection_id: string;
  version: number;
  confirmed_version: number;
  observed_at: string;
  confirmed_at: string;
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
      confirmedVersion: row.confirmed_version,
      confirmedAt: row.confirmed_at,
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
    // The security's close for `day`. A later read of the same day replaces
    // it; an older one never does.
    saveClosePrice({ securityId, day, price }: DailyClose, version: number) {
      db.prepare(
        `INSERT INTO portfolio_close_prices(profile_id,security_id,day,version,payload) VALUES (?,?,?,?,?)
         ON CONFLICT(profile_id,security_id,day) DO UPDATE
           SET version=excluded.version, payload=excluded.payload
           WHERE excluded.version > portfolio_close_prices.version`,
      ).run(
        profileId,
        securityId,
        day,
        version,
        seal(price, 'close-price', securityId, day),
      );
    },
    // By security, then day.
    closePrices(): DailyClose[] {
      return db
        .prepare<
          unknown[],
          { security_id: string; day: string; payload: string }
        >(
          'SELECT security_id,day,payload FROM portfolio_close_prices WHERE profile_id=? ORDER BY security_id,day',
        )
        .all(profileId)
        .map(row => ({
          securityId: row.security_id,
          day: row.day,
          price: open<Price>(
            row.payload,
            'close-price',
            row.security_id,
            row.day,
          ),
        }));
    },
    securities(): Security[] {
      return db
        .prepare<unknown[], { id: string; payload: string }>(
          'SELECT id,payload FROM portfolio_securities WHERE profile_id=? ORDER BY rowid',
        )
        .all(profileId)
        .map(row => open<Security>(row.payload, 'security', row.id));
    },
    // The connection each security came from, by security.
    securityConnections(): Map<string, string> {
      return new Map(
        db
          .prepare<
            unknown[],
            { security_id: string; provider: string; connection_id: string }
          >(
            'SELECT security_id,provider,connection_id FROM portfolio_security_sources WHERE profile_id=?',
          )
          .all(profileId)
          .map(row => [
            row.security_id,
            JSON.stringify([row.provider, row.connection_id]),
          ]),
      );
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
    // A later read of the same positions; an older one changes nothing.
    confirmSnapshot(id: string, version: number, observedAt: string) {
      db.prepare(
        'UPDATE portfolio_holding_snapshots SET confirmed_version=?,confirmed_at=? WHERE profile_id=? AND id=? AND confirmed_version<?',
      ).run(version, observedAt, profileId, id, version);
    },
    insertSnapshot(snapshot: HoldingSnapshot, source: Source, digest: string) {
      db.prepare(
        'INSERT INTO portfolio_holding_snapshots(profile_id,id,account_id,provider,connection_id,version,confirmed_version,observed_at,confirmed_at,digest,payload) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      ).run(
        profileId,
        snapshot.id,
        snapshot.accountId,
        source.provider,
        source.connectionId,
        snapshot.version,
        snapshot.version,
        snapshot.observedAt,
        snapshot.observedAt,
        digest,
        seal(snapshot.positions, 'holdings', snapshot.id),
      );
    },
    // Oldest first.
    /** Whether the account has any holdings snapshot, without opening one. */
    hasSnapshot(accountId: string): boolean {
      return (
        db
          .prepare(
            'SELECT 1 FROM portfolio_holding_snapshots WHERE profile_id=? AND account_id=? LIMIT 1',
          )
          .get(profileId, accountId) !== undefined
      );
    },
    snapshots(accountId: string): HoldingSnapshot[] {
      return db
        .prepare<unknown[], SnapshotRow>(
          `SELECT * FROM portfolio_holding_snapshots WHERE profile_id=? AND account_id=?
           ORDER BY provider, connection_id, version, rowid`,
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
      activity: Omit<Activity, 'missing'>,
      digest: string,
    ) {
      db.prepare(
        `INSERT INTO portfolio_activity(profile_id,id,account_id,date,payload) VALUES (?,?,?,?,?)
         ON CONFLICT(profile_id,id) DO UPDATE SET account_id=excluded.account_id,date=excluded.date,payload=excluded.payload`,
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
         ON CONFLICT(profile_id,provider,connection_id,external_id) DO UPDATE SET version=excluded.version,digest=excluded.digest,missing_version=NULL,missing_at=NULL`,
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
        // Only a later read than the one that left it out brings it back.
        `UPDATE portfolio_activity_sources SET version=MAX(version,?),
           missing_at=CASE WHEN missing_version < ? THEN NULL ELSE missing_at END,
           missing_version=CASE WHEN missing_version < ? THEN NULL ELSE missing_version END
         WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?`,
      ).run(
        version,
        version,
        version,
        profileId,
        source.provider,
        source.connectionId,
        externalId,
      );
    },
    /**
     * Marks the source's records dated within the window, read before this
     * version and not seen in it, as missing since this read. Raising their
     * version makes an older read of them stale. Returns how many.
     */
    markActivityMissing(
      source: Source,
      version: number,
      observedAt: string,
      window: { from: string; to: string },
      seen: ReadonlySet<string>,
    ) {
      const candidates = db
        .prepare<unknown[], { external_id: string }>(
          `SELECT s.external_id FROM portfolio_activity_sources s
           JOIN portfolio_activity a ON a.profile_id=s.profile_id AND a.id=s.activity_id
           WHERE s.profile_id=? AND s.provider=? AND s.connection_id=?
             AND a.date BETWEEN ? AND ? AND s.version < ? AND s.missing_version IS NULL`,
        )
        .all(
          profileId,
          source.provider,
          source.connectionId,
          window.from,
          window.to,
          version,
        )
        .filter(row => !seen.has(row.external_id));
      const mark = db.prepare(
        'UPDATE portfolio_activity_sources SET version=?,missing_version=?,missing_at=? WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
      );
      for (const { external_id } of candidates) {
        mark.run(
          version,
          version,
          observedAt,
          profileId,
          source.provider,
          source.connectionId,
          external_id,
        );
      }
      return candidates.length;
    },
    // The dates the source's activity reads cover, as its latest read gives
    // them: a source sends its whole window each time.
    saveActivityCoverage(
      { source, from, to, readAt, refusedOn }: ActivityCoverage,
      version: number,
    ) {
      db.prepare(
        `INSERT INTO portfolio_activity_coverage(profile_id,provider,connection_id,version,from_date,to_date,read_at,refused_on) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(profile_id,provider,connection_id) DO UPDATE
           SET version=excluded.version, from_date=excluded.from_date,
               to_date=excluded.to_date, read_at=excluded.read_at,
               refused_on=excluded.refused_on
           WHERE excluded.version >= portfolio_activity_coverage.version`,
      ).run(
        profileId,
        source.provider,
        source.connectionId,
        version,
        from,
        to,
        readAt,
        JSON.stringify(refusedOn),
      );
    },
    activityCoverage(): ActivityCoverage[] {
      return db
        .prepare<
          unknown[],
          {
            provider: string;
            connection_id: string;
            from_date: string;
            to_date: string;
            read_at: string;
            refused_on: string;
          }
        >(
          'SELECT provider,connection_id,from_date,to_date,read_at,refused_on FROM portfolio_activity_coverage WHERE profile_id=?',
        )
        .all(profileId)
        .map(row => ({
          source: { provider: row.provider, connectionId: row.connection_id },
          from: row.from_date,
          to: row.to_date,
          readAt: row.read_at,
          refusedOn: JSON.parse(row.refused_on),
        }));
    },
    // By date, then in the order first received. Version and missing come
    // from the source that read the record latest.
    activity(accountId: string): Activity[] {
      return db
        .prepare<
          unknown[],
          {
            id: string;
            payload: string;
            version: number;
            missing_version: number | null;
            missing_at: string | null;
          }
        >(
          `SELECT a.id,a.payload,s.version,s.missing_version,s.missing_at
           FROM portfolio_activity a
           JOIN portfolio_activity_sources s
             ON s.profile_id=a.profile_id AND s.activity_id=a.id
           WHERE a.profile_id=? AND a.account_id=?
             AND s.rowid=(SELECT t.rowid FROM portfolio_activity_sources t
                          WHERE t.profile_id=a.profile_id AND t.activity_id=a.id
                          ORDER BY t.version DESC LIMIT 1)
           ORDER BY a.date, a.rowid`,
        )
        .all(profileId, accountId)
        .map(row => ({
          ...open<Omit<Activity, 'missing'>>(row.payload, 'activity', row.id),
          version: row.version,
          missing:
            row.missing_version === null || row.missing_at === null
              ? null
              : { version: row.missing_version, observedAt: row.missing_at },
        }));
    },
    // The budget row holding each valuation row in this budget, by
    // `<account>:<month>`.
    valuationRows(fileId: string): Map<string, string> {
      return new Map(
        db
          .prepare<
            unknown[],
            { account_id: string; month: string; row_id: string }
          >(
            `SELECT account_id, month, actual_transaction_id AS row_id
               FROM portfolio_valuation_rows WHERE file_id=? AND profile_id=?`,
          )
          .all(fileId, profileId)
          .map(row => [`${row.account_id}:${row.month}`, row.row_id] as const),
      );
    },
    // The valuation row this budget row holds, if any, in any profile: one
    // budget row holds one thing.
    valuationForActual(fileId: string, actualId: string) {
      return db
        .prepare<unknown[], { account_id: string; month: string }>(
          'SELECT account_id, month FROM portfolio_valuation_rows WHERE file_id=? AND actual_transaction_id=?',
        )
        .get(fileId, actualId);
    },
    acknowledgeValuation(
      fileId: string,
      accountId: string,
      month: string,
      actualId: string,
    ) {
      db.prepare(
        `INSERT INTO portfolio_valuation_rows(file_id,profile_id,account_id,month,actual_transaction_id)
         VALUES (?,?,?,?,?)`,
      ).run(fileId, profileId, accountId, month, actualId);
    },
    // Unmapping forgets which rows hold the account's valuations here; they
    // stay in the budget as the user's, and are found again by import ID.
    forgetValuationRows(fileId: string, accountId: string) {
      db.prepare(
        'DELETE FROM portfolio_valuation_rows WHERE file_id=? AND profile_id=? AND account_id=?',
      ).run(fileId, profileId, accountId);
    },
  };
}
export type PortfolioRepository = ReturnType<typeof createPortfolioRepository>;
