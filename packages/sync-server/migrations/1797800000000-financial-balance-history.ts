import { getAccountDb } from '../src/account-db';
import { addBalanceHistory, dropBalanceHistory } from '../src/financial/schema';

// One balance per account, source and day, kept as balances change
// (docs/big-money/FINANCIAL_DATA.md, Balance history). Starts empty: the
// latest balances are sealed for their own rows, and the next refresh
// records them.
export async function up() {
  addBalanceHistory(getAccountDb().db);
}

export async function down() {
  dropBalanceHistory(getAccountDb().db);
}
