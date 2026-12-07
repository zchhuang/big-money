import { getAccountDb } from '../src/account-db';
import {
  addRemovalAcknowledged,
  dropRemovalAcknowledged,
} from '../src/financial/schema';

export async function up() {
  const db = getAccountDb();
  db.transaction(() => addRemovalAcknowledged(db.db));
}
export async function down() {
  const db = getAccountDb();
  db.transaction(() => dropRemovalAcknowledged(db.db));
}
