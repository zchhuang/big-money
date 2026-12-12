import { getAccountDb } from '../src/account-db';
import { addAlertTables, dropAlertTables } from '../src/alerts/schema';

// Alerts of a financial profile and what each member did with them
// (docs/big-money/ALERTS.md).
export async function up() {
  addAlertTables(getAccountDb().db);
}

export async function down() {
  dropAlertTables(getAccountDb().db);
}
