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
      // Merge over what is already there; the old app's files win.
      fs.cpSync(partialDir, currentUserDataDir, {
        recursive: true,
        force: true,
        verbatimSymlinks: true,
      });
      fs.rmSync(partialDir, { recursive: true, force: true });
    } else {
      fs.renameSync(partialDir, currentUserDataDir);
    }
    fs.rmSync(path.join(currentUserDataDir, FAILED_MARKER), { force: true });
    fs.writeFileSync(path.join(currentUserDataDir, COPIED_MARKER), '');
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
