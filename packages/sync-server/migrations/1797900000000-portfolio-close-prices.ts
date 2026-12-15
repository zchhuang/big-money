import { getAccountDb } from '../src/account-db';
import {
  addClosePrices,
  dropClosePrices,
} from '../src/financial/portfolio/schema';

// One closing price per security and day (docs/big-money/FINANCIAL_DATA.md,
// Daily closing prices). Starts empty: the next refresh records the first.
export async function up() {
  addClosePrices(getAccountDb().db);
}

export async function down() {
  dropClosePrices(getAccountDb().db);
}
