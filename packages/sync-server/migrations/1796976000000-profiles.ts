import { getAccountDb } from '../src/account-db';
import { readEncryptionKey } from '../src/plaid/user-ownership-migration';
import {
  moveBankDataToProfiles,
  moveBankDataToUsers,
} from '../src/profiles/ownership-migration';

// Financial profiles own Plaid Items and financial records, and each budget
// keeps its own links to them (docs/big-money/PROFILES.md). Needs
// PLAID_ENCRYPTION_KEY when any are stored, because their ciphertexts are
// re-sealed.
export async function up() {
  moveBankDataToProfiles(getAccountDb().db, readEncryptionKey());
}

export async function down() {
  moveBankDataToUsers(getAccountDb().db);
}
