import { getAccountDb } from '../src/account-db';
import { readEncryptionKey } from '../src/plaid/user-ownership-migration';
import {
  moveSecretsToProfiles,
  moveSecretsToServer,
} from '../src/profiles/secrets';

// The secrets of Actual's other bank-sync connectors move from server-wide and
// per-budget rows to their owners' financial profiles, sealed with
// PLAID_ENCRYPTION_KEY (docs/big-money/PROFILES.md). Needs the key when any
// are stored.
export async function up() {
  moveSecretsToProfiles(getAccountDb().db, readEncryptionKey());
}

export async function down() {
  moveSecretsToServer(getAccountDb().db);
}
