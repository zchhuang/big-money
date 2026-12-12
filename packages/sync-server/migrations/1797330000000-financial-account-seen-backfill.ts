import { getAccountDb } from '../src/account-db';
import { markAccountsGoneBeforeDating } from '../src/plaid/account-seen-backfill';

// Flags the Plaid accounts already dropped before collection dates began, so
// they do not stay undated (docs/big-money/FINANCIAL_DATA.md, When each
// account was last collected).
export async function up() {
  markAccountsGoneBeforeDating(getAccountDb().db);
}

// A one-time data fix: the marks are indistinguishable from a later batch's
// once a refresh has run, and dropping the collection columns (the previous
// migration's down) removes them anyway.
export async function down() {
  // Nothing to undo.
}
