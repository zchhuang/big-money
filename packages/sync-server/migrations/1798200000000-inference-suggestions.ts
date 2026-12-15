import { getAccountDb } from '../src/account-db';
import {
  addInferenceSuggestions,
  dropInferenceSuggestions,
} from '../src/inference/schema';

// Category suggestions (W11 M2): the free tier's consent, when a provider may
// be asked again, and remembered answers. See docs/big-money/INFERENCE.md.
export async function up() {
  addInferenceSuggestions(getAccountDb().db);
}

export async function down() {
  dropInferenceSuggestions(getAccountDb().db);
}
