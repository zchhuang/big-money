import { getAccountDb } from '../src/account-db';
import { addFirstSeen, dropFirstSeen } from '../src/financial/schema';

// When each canonical transaction first arrived, for alerts on new
// transactions (docs/big-money/FINANCIAL_DATA.md, When a transaction first
// arrived). Rows already stored count as history.
export async function up() {
  addFirstSeen(getAccountDb().db);
}

export async function down() {
  dropFirstSeen(getAccountDb().db);
}
