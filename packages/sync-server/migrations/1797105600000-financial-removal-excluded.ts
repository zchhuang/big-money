import { getAccountDb } from '../src/account-db';
import {
  addRemovalExcluded,
  dropRemovalExcluded,
} from '../src/financial/schema';

// Removals recorded before an account is mapped in a budget do not apply there
// (docs/big-money/FINANCIAL_DATA.md, Mapping again).
export async function up() {
  addRemovalExcluded(getAccountDb().db);
}

export async function down() {
  dropRemovalExcluded(getAccountDb().db);
}
