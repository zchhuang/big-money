import { getAccountDb } from '../src/account-db';
import { addAlertMarks, dropAlertMarks } from '../src/alerts/schema';

// Event alerts (W10 M4.1): when a source first saw each connection ready, so
// a new link's initial import never alerts (docs/big-money/ALERTS.md).
export async function up() {
  addAlertMarks(getAccountDb().db);
}

export async function down() {
  dropAlertMarks(getAccountDb().db);
}
