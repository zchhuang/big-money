import { getAccountDb } from '../src/account-db';
import { readEncryptionKey } from '../src/plaid/user-ownership-migration';
import {
  moveSecretsToProfiles,
  moveSecretsToServer,
} from '../src/profiles/secrets';

// The secrets of Actual's other bank-sync connectors move from server-wide and
// per-budget rows to their owners' financial profiles, sealed with
// PLAID_ENCRYPTION_KEY, or held for a start with the key
// (docs/big-money/PROFILES.md, Connector secrets).
export async function up() {
  const { dropped } = moveSecretsToProfiles(
    getAccountDb().db,
    readEncryptionKey(),
  );
  const count = dropped.shared + dropped.unowned + dropped.superseded;
  if (count > 0) {
    console.warn(
      `${count} bank connector secrets were removed (${dropped.shared} on budgets shared with others, ${dropped.unowned} with no owner, ${dropped.superseded} replaced by another credential of the same owner); their owners enter them again in Settings if needed`,
    );
  }
}

export async function down() {
  moveSecretsToServer(getAccountDb().db);
}
