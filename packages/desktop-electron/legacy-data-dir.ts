import fs from 'fs';
import path from 'path';

import type { App, CommandLine } from 'electron';

/** The product name Electron used for the data folder before the rebrand. */
export const LEGACY_PRODUCT_NAME = 'Actual';

/**
 * The data folder's name, whatever the app is called. Electron would name it
 * after `productName`; the app was "Know Thy Wealth" when this folder was
 * made, and its settings, custom budget folder and server data are in it.
 */
const DATA_FOLDER_NAME = 'Know Thy Wealth';

export function userDataDir(appDataDir: string): string {
  return path.join(appDataDir, DATA_FOLDER_NAME);
}

/**
 * Keeps the app on that folder. Call before anything reads `userData`. A
 * folder given on the command line stays.
 */
export function pinUserDataDir(
  app: Pick<App, 'getPath' | 'setPath'> & {
    commandLine: Pick<CommandLine, 'hasSwitch'>;
  },
): void {
  if (app.commandLine.hasSwitch('user-data-dir')) return;
  app.setPath('userData', userDataDir(app.getPath('appData')));
}

/** Written into the new folder once the copy has finished. */
export const COPIED_MARKER = '.copied-from-actual';

/** Written into the new folder when a copy failed, so the next launch retries. */
export const FAILED_MARKER = '.copy-from-actual-failed';

/** Chromium caches that are rebuilt on demand; copying them only slows the first launch. */
const CHROMIUM_CACHE_DIRS = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
]);

export type LegacyCopyResult =
  | { status: 'copied' }
  | { status: 'skipped' }
  | { status: 'failed'; error: unknown };

/** Files a merge replaces are moved under `<prefix><timestamp>` in the new folder. */
export const BACKUP_DIR_PREFIX = '.replaced-by-actual-copy-';

/** An unfinished backup older than this is left over from a crash. */
const STALE_PARTIAL_BACKUP_MS = 60 * 60 * 1000;

const COMPARE_CHUNK_BYTES = 1024 * 1024;

/**
 * Whether two files hold the same bytes. Sizes first, so most differ fast;
 * then chunk by chunk, so a large budget file is never read whole (Node
 * cannot read a file over 2 GiB into one buffer).
 */
function hasSameContent(a: string, b: string): boolean {
  const size = fs.statSync(a).size;
  if (size !== fs.statSync(b).size) return false;
  const fdA = fs.openSync(a, 'r');
  try {
    const fdB = fs.openSync(b, 'r');
    try {
      const bufA = Buffer.alloc(COMPARE_CHUNK_BYTES);
      const bufB = Buffer.alloc(COMPARE_CHUNK_BYTES);
      for (let offset = 0; offset < size; offset += COMPARE_CHUNK_BYTES) {
        const length = Math.min(COMPARE_CHUNK_BYTES, size - offset);
        const readA = fs.readSync(fdA, bufA, 0, length, offset);
        const readB = fs.readSync(fdB, bufB, 0, length, offset);
        if (readA !== readB) return false;
        if (!bufA.subarray(0, readA).equals(bufB.subarray(0, readB))) {
          return false;
        }
      }
      return true;
    } finally {
      fs.closeSync(fdB);
    }
  } finally {
    fs.closeSync(fdA);
  }
}

/**
 * Removes unfinished backups left by merges that crashed. They hold nothing
 * the merge replaced (the merge runs only after a backup is renamed into
 * place), so they can go. A backup's folder name holds the time it started;
 * only those over an hour old are removed, since a recent one may belong to
 * another launch still writing it. Runs on every launch, including those
 * that skip the copy, so a leftover is not kept for good once a retry
 * succeeds.
 */
function removeStalePartialBackups(dir: string): void {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  const staleBefore = Date.now() - STALE_PARTIAL_BACKUP_MS;
  for (const name of names) {
    if (!name.startsWith(BACKUP_DIR_PREFIX) || !name.endsWith('.partial')) {
      continue;
    }
    const startedAt = Number(
      name.slice(BACKUP_DIR_PREFIX.length, -'.partial'.length),
    );
    if (Number.isFinite(startedAt) && startedAt < staleBefore) {
      // Best-effort cleanup: a locked or read-only folder must not stop
      // the app from starting (this runs outside the copy's try).
      try {
        fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      } catch (error) {
        console.warn('Could not remove an unfinished backup', name, error);
      }
    }
  }
}

/**
 * The finished backup folder whose name holds the latest start time, if
 * any. Unfinished (`.partial`) backups are ignored.
 */
function newestBackupDir(targetDir: string): string | null {
  let newest: { dir: string; startedAt: number } | null = null;
  for (const name of fs.readdirSync(targetDir)) {
    if (!name.startsWith(BACKUP_DIR_PREFIX) || name.endsWith('.partial')) {
      continue;
    }
    // A name may carry a `-n` suffix when two backups started in the same
    // millisecond; the time is what comes before it.
    const startedAt = Number(
      name.slice(BACKUP_DIR_PREFIX.length).split('-')[0],
    );
    if (!Number.isFinite(startedAt)) continue;
    if (!newest || startedAt >= newest.startedAt) {
      newest = { dir: path.join(targetDir, name), startedAt };
    }
  }
  return newest?.dir ?? null;
}

function isPlainFile(file: string): boolean {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Copies every file in `targetDir` that a file in `sourceDir` would replace
 * with different content into `backupDir`, keeping relative paths. A file
 * that already matches the old app's copy (left by an earlier attempt) holds
 * nothing to lose and is skipped. So is a file that matches its copy in the
 * newest backup: a merge that failed before reaching it left it as it was,
 * and that backup already holds it. Repeated attempts thus back up only what
 * the app wrote in between. The backup is built under a temporary name and
 * renamed once complete, so a crash never leaves a partial backup behind
 * that looks finished. Makes no folder when nothing needs keeping.
 */
function backUpFilesToReplace(
  sourceDir: string,
  targetDir: string,
  backupDir: string,
): void {
  const partialBackupDir = `${backupDir}.partial`;
  fs.rmSync(partialBackupDir, { recursive: true, force: true });
  const latestBackup = newestBackupDir(targetDir);
  let hasBackedUp = false;
  for (const entry of fs.readdirSync(sourceDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    const relative = path.relative(
      sourceDir,
      path.join(entry.parentPath, entry.name),
    );
    const existing = path.join(targetDir, relative);
    let isFile = false;
    try {
      isFile = !fs.lstatSync(existing).isDirectory();
    } catch {
      continue;
    }
    if (!isFile) continue;
    const source = path.join(sourceDir, relative);
    if (
      !fs.lstatSync(existing).isSymbolicLink() &&
      !fs.lstatSync(source).isSymbolicLink() &&
      hasSameContent(existing, source)
    ) {
      continue;
    }
    const previous = latestBackup && path.join(latestBackup, relative);
    if (
      previous &&
      isPlainFile(existing) &&
      isPlainFile(previous) &&
      hasSameContent(existing, previous)
    ) {
      continue;
    }
    const backup = path.join(partialBackupDir, relative);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.cpSync(existing, backup, { verbatimSymlinks: true });
    hasBackedUp = true;
  }
  if (!hasBackedUp) return;
  let finalDir = backupDir;
  for (let n = 1; fs.existsSync(finalDir); n++) finalDir = `${backupDir}-${n}`;
  fs.renameSync(partialBackupDir, finalDir);
}

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Whether the new folder already holds this app's data: a finished copy, or
 * settings this app wrote itself (a fresh install, or a build from before the
 * marker existed). A failed copy is retried even after the app wrote settings.
 */
function hasOwnData(dir: string): boolean {
  if (fs.existsSync(path.join(dir, FAILED_MARKER))) return false;
  return (
    fs.existsSync(path.join(dir, COPIED_MARKER)) ||
    fs.existsSync(path.join(dir, 'global-store.json'))
  );
}

/**
 * The app's first rename, from "Actual" to "Know Thy Wealth", moved the
 * per-user data folder (see `userDataDir`). That folder holds
 * global-store.json (settings, custom budget folder, server config) and the
 * embedded sync server's files.
 *
 * On the first launch after the rename, copy the old folder into the new one.
 * Copying rather than sharing keeps the old folder exactly as it was, so an
 * upstream Actual install still using it, or a downgrade, is not handed this
 * fork's sync-server migrations. The new folder may already exist (Electron
 * can create it early, or a failed copy left one), so "not copied yet" is
 * decided by its contents, not by whether it exists.
 *
 * Call before `app` is ready. On failure the caller should tell the user once
 * the app is ready; the next launch tries again.
 */
export function copyLegacyUserData(
  appDataDir: string,
  currentUserDataDir: string,
): LegacyCopyResult {
  const legacyDir = path.join(appDataDir, LEGACY_PRODUCT_NAME);
  removeStalePartialBackups(currentUserDataDir);
  if (
    path.resolve(legacyDir) === path.resolve(currentUserDataDir) ||
    hasOwnData(currentUserDataDir) ||
    !isDirectory(legacyDir)
  ) {
    return { status: 'skipped' };
  }

  // Copy beside the target first, so a copy cut short by a crash never looks
  // finished: the marker is written only after everything else is in place.
  const partialDir = `${currentUserDataDir}.copying`;
  fs.rmSync(partialDir, { recursive: true, force: true });
  try {
    // Copy what a symlinked folder points at, not the link itself; a copied
    // link would share the data again.
    const sourceDir = fs.realpathSync(legacyDir);
    fs.cpSync(sourceDir, partialDir, {
      recursive: true,
      verbatimSymlinks: true,
      filter: source =>
        path.dirname(source) !== sourceDir ||
        !CHROMIUM_CACHE_DIRS.has(path.basename(source)),
    });

    if (fs.existsSync(currentUserDataDir)) {
      // Mark the merge unfinished first, so a crash part-way through it is
      // retried on the next launch instead of looking done.
      fs.writeFileSync(path.join(currentUserDataDir, FAILED_MARKER), '');
      // The old app's files win, but whatever they replace is kept in a
      // backup folder: after a failed copy the app may have run and written
      // data of its own.
      backUpFilesToReplace(
        partialDir,
        currentUserDataDir,
        path.join(currentUserDataDir, `${BACKUP_DIR_PREFIX}${Date.now()}`),
      );
      fs.cpSync(partialDir, currentUserDataDir, {
        recursive: true,
        force: true,
        verbatimSymlinks: true,
      });
      fs.rmSync(partialDir, { recursive: true, force: true });
    } else {
      fs.renameSync(partialDir, currentUserDataDir);
    }
    // Finished marker first: until the failed marker is gone, a crash here
    // still means "retry", and the retry is harmless.
    fs.writeFileSync(path.join(currentUserDataDir, COPIED_MARKER), '');
    fs.rmSync(path.join(currentUserDataDir, FAILED_MARKER), { force: true });
    return { status: 'copied' };
  } catch (error) {
    fs.rmSync(partialDir, { recursive: true, force: true });
    try {
      fs.mkdirSync(currentUserDataDir, { recursive: true });
      fs.writeFileSync(path.join(currentUserDataDir, FAILED_MARKER), '');
    } catch {
      // Without the marker, a later launch retries only if the app has not
      // written settings yet.
    }
    console.error('Could not copy the previous Actual data folder:', error);
    return { status: 'failed', error };
  }
}
