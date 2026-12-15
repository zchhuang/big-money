import { getAccountDb } from '../src/account-db';
import { addAlertDelivery, dropAlertDelivery } from '../src/alerts/schema';

// Phone delivery (W10 M3): each person's Bark channels, the delivery log,
// and a person's quiet hours and lock-screen choice. See
// docs/big-money/ALERTS.md.
export async function up() {
  addAlertDelivery(getAccountDb().db);
}

export async function down() {
  dropAlertDelivery(getAccountDb().db);
}
