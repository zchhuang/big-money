import { getAccountDb } from '../src/account-db';
import {
  addRefundTables,
  dropRefundTables,
} from '../src/financial/refunds/schema';

// Refunds and repayments matched to the purchases they pay back, and what
// each budget did with them (docs/big-money/FINANCIAL_DATA.md).
export async function up() {
  addRefundTables(getAccountDb().db);
}

export async function down() {
  dropRefundTables(getAccountDb().db);
}
