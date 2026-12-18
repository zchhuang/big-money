import type {
  EquityCompanyInput,
  EquityDocumentInfo,
  EquityGrantInput,
} from '@actual-app/core/types/models';
import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

export type StoredCompany = {
  id: string;
  revision: number;
  ingestedVersion: number;
  isClosed: boolean;
  createdAt: string;
  input: EquityCompanyInput;
};
export type StoredGrant = {
  id: string;
  companyId: string;
  createdAt: string;
  input: EquityGrantInput;
};
export type StoredDocument = EquityDocumentInfo & { grantId: string };

type CompanyRow = {
  id: string;
  revision: number;
  ingested_version: number;
  closed: number;
  created_at: string;
  payload: string;
};

// SQL and encryption for equity entered by hand, scoped to one financial
// profile. The AAD names the profile, the record kind and its ID, so a sealed
// value moved to another row or profile does not open. The service owns every
// decision and runs these inside `atomic`.
export function createEquityRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  const context = (...parts: string[]) =>
    JSON.stringify(['equity-profile-v1', profileId, ...parts]);
  function seal(value: unknown, ...parts: string[]) {
    return vault.seal(value, context(...parts));
  }
  function open<T>(ciphertext: string, ...parts: string[]): T {
    // Only this repository writes these authenticated, encrypted records.
    return vault.open(ciphertext, context(...parts)) as T;
  }
  function companyOf(row: CompanyRow): StoredCompany {
    return {
      id: row.id,
      revision: row.revision,
      ingestedVersion: row.ingested_version,
      isClosed: row.closed === 1,
      createdAt: row.created_at,
      input: open<EquityCompanyInput>(row.payload, 'company', row.id),
    };
  }

  return {
    atomic<T>(work: () => T): T {
      return db.transaction(work)();
    },
    /** Open and closed, oldest first. */
    companies(): StoredCompany[] {
      return db
        .prepare<[string], CompanyRow>(
          'SELECT id,revision,ingested_version,closed,created_at,payload FROM equity_companies WHERE profile_id=? ORDER BY created_at,rowid',
        )
        .all(profileId)
        .map(companyOf);
    },
    company(id: string): StoredCompany | null {
      const row = db
        .prepare<[string, string], CompanyRow>(
          'SELECT id,revision,ingested_version,closed,created_at,payload FROM equity_companies WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      return row ? companyOf(row) : null;
    },
    insertCompany(id: string, input: EquityCompanyInput, createdAt: string) {
      db.prepare(
        'INSERT INTO equity_companies(profile_id,id,revision,created_at,payload) VALUES (?,?,1,?,?)',
      ).run(profileId, id, createdAt, seal(input, 'company', id));
    },
    updateCompany(id: string, input: EquityCompanyInput) {
      db.prepare(
        'UPDATE equity_companies SET payload=?, revision=revision+1 WHERE profile_id=? AND id=?',
      ).run(seal(input, 'company', id), profileId, id);
    },
    /** A change to its grants is a new revision of the company. */
    touchCompany(id: string) {
      db.prepare(
        'UPDATE equity_companies SET revision=revision+1 WHERE profile_id=? AND id=?',
      ).run(profileId, id);
    },
    closeCompany(id: string) {
      db.prepare(
        'UPDATE equity_companies SET closed=1, revision=revision+1 WHERE profile_id=? AND id=?',
      ).run(profileId, id);
      // Its grants and their documents go with it (ON DELETE CASCADE).
      db.prepare(
        'DELETE FROM equity_grants WHERE profile_id=? AND company_id=?',
      ).run(profileId, id);
    },
    markIngested(id: string, version: number) {
      db.prepare(
        'UPDATE equity_companies SET ingested_version=? WHERE profile_id=? AND id=?',
      ).run(version, profileId, id);
    },
    /** A company's grants, oldest first. */
    grants(companyId: string): StoredGrant[] {
      return db
        .prepare<
          [string, string],
          { id: string; created_at: string; payload: string }
        >(
          'SELECT id,created_at,payload FROM equity_grants WHERE profile_id=? AND company_id=? ORDER BY created_at,rowid',
        )
        .all(profileId, companyId)
        .map(row => ({
          id: row.id,
          companyId,
          createdAt: row.created_at,
          input: open<EquityGrantInput>(row.payload, 'grant', row.id),
        }));
    },
    /** The company a grant belongs to, or null when there is no such grant. */
    grantCompany(id: string): string | null {
      return (
        db
          .prepare<[string, string], { company_id: string }>(
            'SELECT company_id FROM equity_grants WHERE profile_id=? AND id=?',
          )
          .get(profileId, id)?.company_id ?? null
      );
    },
    saveGrant(
      id: string,
      companyId: string,
      input: EquityGrantInput,
      createdAt: string,
    ) {
      db.prepare(
        `INSERT INTO equity_grants(profile_id,id,company_id,created_at,payload) VALUES (?,?,?,?,?)
         ON CONFLICT(profile_id,id) DO UPDATE SET payload=excluded.payload`,
      ).run(profileId, id, companyId, createdAt, seal(input, 'grant', id));
    },
    deleteGrant(id: string) {
      db.prepare('DELETE FROM equity_grants WHERE profile_id=? AND id=?').run(
        profileId,
        id,
      );
    },
    /** Every document's description, without contents, by grant. */
    documents(): StoredDocument[] {
      return db
        .prepare<[string], { id: string; grant_id: string; info: string }>(
          'SELECT id,grant_id,info FROM equity_documents WHERE profile_id=? ORDER BY added_at,id',
        )
        .all(profileId)
        .map(row => ({
          ...open<EquityDocumentInfo>(row.info, 'document-info', row.id),
          grantId: row.grant_id,
        }));
    },
    documentCount(grantId: string): number {
      return (
        db
          .prepare<[string, string], { count: number }>(
            'SELECT COUNT(*) AS count FROM equity_documents WHERE profile_id=? AND grant_id=?',
          )
          .get(profileId, grantId)?.count ?? 0
      );
    },
    insertDocument(grantId: string, info: EquityDocumentInfo, content: Buffer) {
      db.prepare(
        'INSERT INTO equity_documents(profile_id,id,grant_id,size,added_at,info,content) VALUES (?,?,?,?,?,?,?)',
      ).run(
        profileId,
        info.id,
        grantId,
        info.size,
        info.addedAt,
        seal(info, 'document-info', info.id),
        seal(content.toString('base64'), 'document', info.id),
      );
    },
    /** A document and its contents, or null when there is no such one. */
    document(id: string): { info: StoredDocument; content: Buffer } | null {
      const row = db
        .prepare<
          [string, string],
          { grant_id: string; info: string; content: string }
        >(
          'SELECT grant_id,info,content FROM equity_documents WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      if (!row) return null;
      return {
        info: {
          ...open<EquityDocumentInfo>(row.info, 'document-info', id),
          grantId: row.grant_id,
        },
        content: Buffer.from(
          open<string>(row.content, 'document', id),
          'base64',
        ),
      };
    },
    deleteDocument(id: string): boolean {
      return (
        db
          .prepare('DELETE FROM equity_documents WHERE profile_id=? AND id=?')
          .run(profileId, id).changes > 0
      );
    },
  };
}
export type EquityRepository = ReturnType<typeof createEquityRepository>;
