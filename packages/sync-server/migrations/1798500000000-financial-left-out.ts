import { getAccountDb } from '../src/account-db';
import { addLeftOut, dropLeftOut } from '../src/financial/schema';

// The accounts a person keeps out of a budget, so the app does not add them
// by itself (docs/big-money/FINANCIAL_DATA.md, Adding an account by itself).
// Starts empty: an earlier "Don't import" was never sent to the server.
export async function up() {
  addLeftOut(getAccountDb().db);
}

export async function down() {
  dropLeftOut(getAccountDb().db);
}
