import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import { parseMigrationRecord } from '#migration-record';

import { isMissing } from './local-target';
import {
  ARCHIVE_ACCOUNT_DB,
  ARCHIVE_MIGRATION_STATE,
  ARCHIVE_USER_FILES,
} from './models';
import type { ManifestFile, ServerLayout } from './models';

// A consistent copy of a running server's data in `contentDir`, laid out as
// the archive holds it. Plaintext: the caller keeps `contentDir` private and
// removes it.
//
// account.sqlite is copied with SQLite's online backup, on the server's own
// connection when there is one, so writers are not blocked and a write during
// the copy restarts it. The budgets are the ones that copy lists: a budget
// created after it is in the next backup. Blobs are replaced atomically by
// the sync server, so a copy sees the old or the new file. A budget synced
// between the two copies is at most one sync ahead of its row, which Actual's
// sync already handles.
// The sync server's own rule for file and group ids (util/paths.ts), kept
// here so this module does not load the server config.
const SAFE_ID = /^[a-zA-Z0-9_-]+$/;

export async function snapshotServer(
  accountDb: Database.Database,
  layout: ServerLayout,
  contentDir: string,
): Promise<string[]> {
  await mkdir(join(contentDir, 'server-files'), {
    recursive: true,
    mode: 0o700,
  });
  await mkdir(join(contentDir, ARCHIVE_USER_FILES), { mode: 0o700 });
  const paths: string[] = [ARCHIVE_ACCOUNT_DB];
  const accountCopy = join(contentDir, ARCHIVE_ACCOUNT_DB);
  await accountDb.backup(accountCopy);

  const copy = new Database(accountCopy, { readonly: true });
  let budgets: { id: string; group_id: string | null }[];
  try {
    budgets = copy
      .prepare<[], { id: string; group_id: string | null }>(
        'SELECT id, group_id FROM files ORDER BY id',
      )
      .all();
  } finally {
    copy.close();
  }

  for (const budget of budgets) {
    if (SAFE_ID.test(budget.id)) {
      const name = `${ARCHIVE_USER_FILES}/file-${budget.id}.blob`;
      if (
        await copyIfPresent(
          join(layout.userFiles, `file-${budget.id}.blob`),
          join(contentDir, name),
        )
      ) {
        paths.push(name);
      }
    }
    if (budget.group_id && SAFE_ID.test(budget.group_id)) {
      const name = `${ARCHIVE_USER_FILES}/group-${budget.group_id}.sqlite`;
      const source = join(layout.userFiles, `group-${budget.group_id}.sqlite`);
      if (await exists(source)) {
        const group = new Database(source, {
          readonly: true,
          fileMustExist: true,
        });
        try {
          await group.backup(join(contentDir, name));
        } finally {
          group.close();
        }
        paths.push(name);
      }
    }
  }

  if (
    await copyIfPresent(
      layout.migrationState,
      join(contentDir, ARCHIVE_MIGRATION_STATE),
    )
  ) {
    paths.push(ARCHIVE_MIGRATION_STATE);
  }
  return paths;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

async function copyIfPresent(from: string, to: string): Promise<boolean> {
  try {
    await copyFile(from, to);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

export async function describeFile(
  contentDir: string,
  path: string,
): Promise<ManifestFile> {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(join(contentDir, path))) {
    const bytes: Buffer = chunk;
    hash.update(bytes);
    size += bytes.length;
  }
  return { path, size, sha256: hash.digest('hex') };
}

/** Applied migration titles in a `.migrate` file, oldest first. */
export async function appliedMigrations(stateFile: string): Promise<string[]> {
  let text: string;
  try {
    text = await readFile(stateFile, 'utf8');
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const state: unknown = parseMigrationRecord(stateFile, text);
  if (
    typeof state !== 'object' ||
    state === null ||
    !('migrations' in state) ||
    !Array.isArray(state.migrations)
  ) {
    return [];
  }
  return state.migrations.flatMap((migration: unknown) =>
    typeof migration === 'object' &&
    migration !== null &&
    'title' in migration &&
    typeof migration.title === 'string' &&
    'timestamp' in migration &&
    migration.timestamp != null
      ? [migration.title]
      : [],
  );
}
