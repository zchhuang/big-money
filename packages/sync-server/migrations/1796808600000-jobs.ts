import { getAccountDb } from '../src/account-db';
import { applyJobsSchema, dropJobsSchema } from '../src/jobs/schema';

export async function up() {
  const db = getAccountDb();
  db.transaction(() => applyJobsSchema(db.db));
}
export async function down() {
  const db = getAccountDb();
  db.transaction(() => dropJobsSchema(db.db));
}
