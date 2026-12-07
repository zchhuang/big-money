import { getAccountDb } from '../src/account-db';
import {
  moveBankDataToBudgets,
  moveBankDataToUsers,
  readEncryptionKey,
} from '../src/plaid/user-ownership-migration';

// Plaid Items and financial records belong to users, not budgets
// (docs/big-money/USER_ACCOUNTS.md). Needs PLAID_ENCRYPTION_KEY when any are
// stored, because their ciphertexts are re-sealed.
export async function up() {
  moveBankDataToUsers(getAccountDb().db, readEncryptionKey());
}

export async function down() {
  moveBankDataToBudgets(getAccountDb().db);
}
