import fs from 'fs';
import path from 'path';

/** The product name Electron used for the data folder before the rebrand. */
export const LEGACY_PRODUCT_NAME = 'Actual';

/** Chromium caches that are rebuilt on demand; copying them only slows the first launch. */
const CHROMIUM_CACHE_DIRS = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
]);

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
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
 * fork's sync-server migrations. Must run before Electron creates the new
 * folder, i.e. before `app` is ready.
 *
 * Returns true when it copied.
 */
export function copyLegacyUserData(
  appDataDir: string,
  currentUserDataDir: string,
): boolean {
  const legacyDir = path.join(appDataDir, LEGACY_PRODUCT_NAME);
  if (
    path.resolve(legacyDir) === path.resolve(currentUserDataDir) ||
    fs.existsSync(currentUserDataDir) ||
    !isDirectory(legacyDir)
  ) {
    return false;
  }

  // Copy beside the target and rename into place, so a copy cut short by a
  // crash is never mistaken for a finished one on the next launch. A copy that
  // fails with an error is not retried: Electron then creates the new folder,
  // and the old one stays as it was.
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
    fs.renameSync(partialDir, currentUserDataDir);
    return true;
  } catch (error) {
    fs.rmSync(partialDir, { recursive: true, force: true });
    console.error('Could not copy the previous Actual data folder:', error);
    return false;
  }
}
