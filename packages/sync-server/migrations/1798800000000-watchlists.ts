import { getAccountDb } from '../src/account-db';
import {
  applyWatchlistSchema,
  dropWatchlistSchema,
} from '../src/watchlists/schema';

// Watchlists: named lists of tickers, sealed and owned by the financial
// profile (docs/big-money/FINANCIAL_DATA.md, Watchlists).
export async function up() {
  applyWatchlistSchema(getAccountDb().db);
}

export async function down() {
  dropWatchlistSchema(getAccountDb().db);
}
