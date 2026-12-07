import fs from 'fs';
import path from 'path';

/** The product name Electron used for the data folder before the rebrand. */
export const LEGACY_PRODUCT_NAME = 'Actual';

/**
 * Electron names the per-user data folder after `productName`. Renaming the
 * app from "Actual" to "Know Thy Wealth" would move that folder, leaving
 * global-store.json (settings, custom budget folder, server config) and the
 * embedded sync server's files behind. Keep using the old folder for anyone
 * who already has one and no new one yet; fresh installs get the new name.
 */
export function resolveUserDataDir(
  appDataDir: string,
  currentUserDataDir: string,
): string {
  const legacyDir = path.join(appDataDir, LEGACY_PRODUCT_NAME);
  if (
    path.resolve(legacyDir) !== path.resolve(currentUserDataDir) &&
    !fs.existsSync(currentUserDataDir) &&
    fs.existsSync(legacyDir)
  ) {
    return legacyDir;
  }
  return currentUserDataDir;
}
