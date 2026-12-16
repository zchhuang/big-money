import { getAccountDb } from '../src/account-db';
import { addInferenceNames, dropInferenceNames } from '../src/inference/schema';

// The owner's word that AI may be told any name on a bank transaction (W11).
// See docs/big-money/INFERENCE.md.
export async function up() {
  addInferenceNames(getAccountDb().db);
}

export async function down() {
  dropInferenceNames(getAccountDb().db);
}
