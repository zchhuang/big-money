import { getAccountDb } from '../src/account-db';
import {
  applyBackupSettingsSchema,
  dropBackupSettingsSchema,
} from '../src/backups/settings';

// Backups on by default (W8.2 M2.1): the owner's switch and the public key
// the app sent (docs/big-money/BACKUP.md).
export async function up() {
  applyBackupSettingsSchema(getAccountDb().db);
}

export async function down() {
  dropBackupSettingsSchema(getAccountDb().db);
}
