import { getAccountDb } from '../src/account-db';
import {
  addAccountBalances,
  dropAccountBalances,
} from '../src/financial/schema';

// The balance each source reports for each account, for opening rows and the
// balance check (docs/big-money/FINANCIAL_DATA.md, Bank balances).
export async function up() {
  addAccountBalances(getAccountDb().db);
}

export async function down() {
  dropAccountBalances(getAccountDb().db);
}
