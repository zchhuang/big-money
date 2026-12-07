import fs from 'fs';
import path from 'path';

/** The product name Electron used for the data folder before the rebrand. */
export const LEGACY_PRODUCT_NAME = 'Actual';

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

  // Copy beside the target and rename into place, so an interrupted copy is
  // never mistaken for a finished one on the next launch.
  const partialDir = `${currentUserDataDir}.copying`;
  fs.rmSync(partialDir, { recursive: true, force: true });
  try {
    fs.cpSync(legacyDir, partialDir, {
      recursive: true,
      verbatimSymlinks: true,
    });
    fs.renameSync(partialDir, currentUserDataDir);
    return true;
  } catch (error) {
    fs.rmSync(partialDir, { recursive: true, force: true });
    console.error('Could not copy the previous Actual data folder:', error);
    return false;
  }
}
