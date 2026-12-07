import { getAccountDb } from '../src/account-db';
import {
  addImportStartDate,
  dropImportStartDate,
} from '../src/financial/schema';

export async function up() {
  const db = getAccountDb();
  db.transaction(() => addImportStartDate(db.db));
}
export async function down() {
  const db = getAccountDb();
  db.transaction(() => dropImportStartDate(db.db));
}
