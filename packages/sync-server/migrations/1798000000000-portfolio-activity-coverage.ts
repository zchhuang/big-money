import { getAccountDb } from '../src/account-db';
import {
  addActivityCoverage,
  dropActivityCoverage,
} from '../src/financial/portfolio/schema';

// The dates each connection's investment activity reads cover
// (docs/big-money/FINANCIAL_DATA.md, Money added). Starts empty: the next
// refresh records them.
export async function up() {
  addActivityCoverage(getAccountDb().db);
}

export async function down() {
  dropActivityCoverage(getAccountDb().db);
}
