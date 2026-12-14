import { readEncryptionKey } from '#plaid/user-ownership-migration';

/**
 * Alerts are sealed with the server's vault key (`PLAID_ENCRYPTION_KEY`),
 * like the financial records they describe. They need the key, not Plaid
 * itself: a server with backups and no Plaid still has backup alerts. Null
 * when the key is unset or not valid (Plaid's own status reports that).
 */
export function alertsVaultKey(env = process.env): Buffer | null {
  try {
    return readEncryptionKey(env);
  } catch {
    return null;
  }
}
