import { getAccountDb } from '../src/account-db';
import {
  addTransferTables,
  dropTransferTables,
} from '../src/financial/transfers/schema';

// Transfers between a profile's own accounts, and what each budget did with
// them (docs/big-money/FINANCIAL_DATA.md, Transfers).
export async function up() {
  addTransferTables(getAccountDb().db);
}

export async function down() {
  dropTransferTables(getAccountDb().db);
}
