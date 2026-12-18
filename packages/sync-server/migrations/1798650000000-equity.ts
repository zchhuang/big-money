import { getAccountDb } from '../src/account-db';
import { applyEquitySchema, dropEquitySchema } from '../src/equity/schema';

// Equity entered by hand: companies, grants and their documents, sealed and
// owned by the financial profile (docs/big-money/FINANCIAL_DATA.md, Equity
// entered by hand).
export async function up() {
  applyEquitySchema(getAccountDb().db);
}

export async function down() {
  dropEquitySchema(getAccountDb().db);
}
