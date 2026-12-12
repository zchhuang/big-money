import { getAccountDb } from '../src/account-db';
import {
  addPortfolioTables,
  dropPortfolioTables,
} from '../src/financial/portfolio/schema';

// Securities, holding snapshots and investment activity of each financial
// profile (docs/big-money/FINANCIAL_DATA.md, Portfolio).
export async function up() {
  addPortfolioTables(getAccountDb().db);
}

export async function down() {
  dropPortfolioTables(getAccountDb().db);
}
