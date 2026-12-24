import { getAccountDb } from '../src/account-db';
import {
  applyTradeOrderSchema,
  dropTradeOrderSchema,
} from '../src/trade-orders/schema';

// The trade log: orders placed at a broker, logged by hand, sealed and owned
// by the financial profile (docs/big-money/FINANCIAL_DATA.md, Trade log).
export async function up() {
  applyTradeOrderSchema(getAccountDb().db);
}

export async function down() {
  dropTradeOrderSchema(getAccountDb().db);
}
