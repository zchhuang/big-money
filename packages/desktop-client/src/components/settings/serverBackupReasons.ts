import type { TFunction } from 'i18next';

/**
 * Why a backup setting could not be read or changed, in plain words. The
 * reasons are the server's `/backups` codes and the app's own; anything else
 * gets a general sentence, never the raw code alone.
 */
export function backupReasonText(t: TFunction, reason: string): string {
  switch (reason) {
    case 'not-owner':
      return t('Only the server owner can change backups.');
    case 'key-from-env':
      return t(
        'The backup key is set on the server (BACKUP_RECIPIENTS), so it cannot be changed here.',
      );
    case 'off-by-env':
      return t(
        'Backups are turned off on the server (BACKUP=off), so they cannot be turned on here.',
      );
    case 'key-exists':
      return t(
        'A backup key was already saved, perhaps from another window. Reload this page and try again.',
      );
    case 'invalid-recipient':
      return t(
        'The server did not accept the key. Make a new key and try again.',
      );
    case 'network-failure':
    case 'no-server':
      return t(
        'The server could not be reached. Check your connection and try again.',
      );
    case 'unauthorized':
    case 'token-expired':
      return t('You are signed out. Sign in again and try again.');
    default:
      return t('Something went wrong on the server. Try again.');
  }
}
