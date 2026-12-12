import { getAccountDb } from '../src/account-db';
import {
  addAccountBalances,
  addOpeningRows,
  dropAccountBalances,
  dropOpeningRows,
} from '../src/financial/schema';

// The balance each source reports for each account, for opening rows and the
// balance check, and the budget row holding each opening
// (docs/big-money/FINANCIAL_DATA.md, Bank balances and opening rows).
export async function up() {
  const { db } = getAccountDb();
  addAccountBalances(db);
  addOpeningRows(db);
}

export async function down() {
  const { db } = getAccountDb();
  dropOpeningRows(db);
  dropAccountBalances(db);
}
