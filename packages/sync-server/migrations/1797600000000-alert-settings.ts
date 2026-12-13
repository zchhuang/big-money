import { getAccountDb } from '../src/account-db';
import { addAlertSettings, dropAlertSettings } from '../src/alerts/schema';

// Alert settings (W10 M4.2): what a profile is told (types on or off,
// thresholds, watched accounts) and how a person is reached (timezone,
// summary time). See docs/big-money/ALERTS.md.
export async function up() {
  addAlertSettings(getAccountDb().db);
}

export async function down() {
  dropAlertSettings(getAccountDb().db);
}
