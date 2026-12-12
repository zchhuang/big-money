import { getAccountDb } from '../src/account-db';
import { addAccountSeen, dropAccountSeen } from '../src/financial/schema';

// When a source last reported each account, so Bank Sync can show each
// account's last collection and one a refresh stopped returning
// (docs/big-money/FINANCIAL_DATA.md, When each account was last collected).
export async function up() {
  addAccountSeen(getAccountDb().db);
}

export async function down() {
  dropAccountSeen(getAccountDb().db);
}
