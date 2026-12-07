import fs from 'fs';
import path from 'path';

/** The product name Electron used for the data folder before the rebrand. */
export const LEGACY_PRODUCT_NAME = 'Actual';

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

/**
 * Copies every file in `targetDir` that a file in `sourceDir` would replace
 * into `backupDir`, keeping relative paths. Does nothing if none would be.
 */
function backUpFilesToReplace(
  sourceDir: string,
  targetDir: string,
  backupDir: string,
): void {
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
    const backup = path.join(backupDir, relative);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.cpSync(existing, backup, { verbatimSymlinks: true });
  }
}

/** Whether an earlier merge already backed up files in `dir`. */
function hasBackup(dir: string): boolean {
  return fs.readdirSync(dir).some(name => name.startsWith(BACKUP_DIR_PREFIX));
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
 * Electron names the per-user data folder after `productName`, so renaming the
 * app from "Actual" to "Know Thy Wealth" moves it. That folder holds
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
      // data of its own. Only the first attempt's backup holds those files;
      // a later retry would back up the old app's copies, so it makes none.
      if (!hasBackup(currentUserDataDir)) {
        backUpFilesToReplace(
          partialDir,
          currentUserDataDir,
          path.join(currentUserDataDir, `${BACKUP_DIR_PREFIX}${Date.now()}`),
        );
      }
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
