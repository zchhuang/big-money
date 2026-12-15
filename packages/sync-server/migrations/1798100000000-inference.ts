import { getAccountDb } from '../src/account-db';
import {
  addInferenceTables,
  dropInferenceTables,
} from '../src/inference/schema';

// The model layer (W11 M1): a profile's AI settings and one usage row per
// call. See docs/big-money/INFERENCE.md.
export async function up() {
  addInferenceTables(getAccountDb().db);
}

export async function down() {
  dropInferenceTables(getAccountDb().db);
}
