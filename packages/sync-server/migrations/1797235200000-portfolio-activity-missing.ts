import { getAccountDb } from '../src/account-db';
import {
  addActivityMissing,
  dropActivityMissing,
} from '../src/financial/portfolio/schema';

// When a later read of its window left an investment activity record out
// (docs/big-money/FINANCIAL_DATA.md, Portfolio).
export async function up() {
  addActivityMissing(getAccountDb().db);
}

export async function down() {
  dropActivityMissing(getAccountDb().db);
}
