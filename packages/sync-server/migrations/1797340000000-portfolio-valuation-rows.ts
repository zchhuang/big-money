import { getAccountDb } from '../src/account-db';
import {
  addValuationRows,
  dropValuationRows,
} from '../src/financial/portfolio/schema';

// The budget rows holding each investment account's monthly valuation rows
// (docs/big-money/FINANCIAL_DATA.md, Tracking accounts).
export async function up() {
  addValuationRows(getAccountDb().db);
}

export async function down() {
  dropValuationRows(getAccountDb().db);
}
