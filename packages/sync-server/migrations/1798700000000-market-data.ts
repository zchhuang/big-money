import { getAccountDb } from '../src/account-db';
import {
  addMarketDataTables,
  dropMarketDataTables,
} from '../src/market-data/schema';

// Public market data (W5.8): instruments, the latest quotes and daily bars,
// shared by the whole server. See docs/big-money/MARKET_DATA.md.
export async function up() {
  addMarketDataTables(getAccountDb().db);
}

export async function down() {
  dropMarketDataTables(getAccountDb().db);
}
