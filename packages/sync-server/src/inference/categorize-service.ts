// Category suggestions for the app's Review screen (W11 M2). The app names
// bank transactions and its category names; which of those transactions may be
// asked about, and what is said of them, is decided here. Nothing is stored
// about them: a suggestion lives in the app's review feedback.
import { businessOf } from './merchants';
import type { BankTransaction } from './merchants';
import type { Failure, ItemAnswer, Provenance } from './models';
import { isRecord } from './providers/json';
import type { InferenceService } from './service';

export const MAX_TRANSACTIONS = 100;
const MAX_CATEGORIES = 300;
const MAX_CATEGORY_LENGTH = 200;

export type CategorizeResult = {
  /** By transaction. One that is missing was not asked about: see `stopped`. */
  answers: Record<string, ItemAnswer<string> | { kind: 'skipped' }>;
  stopped: Failure | null;
  provenance: Provenance | null;
};

export function createCategorizeService(
  tasks: InferenceService,
  transactions: (ids: readonly string[]) => BankTransaction[],
) {
  return {
    /** Null for a request that is not one. */
    async categorize(raw: unknown): Promise<CategorizeResult | null> {
      const request = readRequest(raw);
      if (!request) return null;
      const { ids, categories } = request;
      // Before any record is opened: off means off.
      const refused = tasks.refusal('categorize');
      if (refused) return { answers: {}, stopped: refused, provenance: null };

      const found = new Map(transactions(ids).map(t => [t.id, t]));
      const asked = ids.flatMap(id => {
        const transaction = found.get(id);
        const item = transaction && businessOf(transaction);
        return item ? [{ id, item }] : [];
      });
      const result = await tasks.runItems(
        'categorize',
        asked.map(({ item }) => item),
        { categories },
      );
      const answers = new Map<string, CategorizeResult['answers'][string]>(
        ids.map(id => [id, { kind: 'skipped' }]),
      );
      asked.forEach(({ id }, i) => {
        const answer = result.answers[i];
        if (answer) answers.set(id, answer);
        else answers.delete(id);
      });
      return {
        answers: Object.fromEntries(answers),
        stopped: result.stopped,
        provenance: result.provenance,
      };
    },
  };
}

function readRequest(
  raw: unknown,
): { ids: string[]; categories: string[] } | null {
  if (!isRecord(raw)) return null;
  const ids = readTexts(raw.transactions, MAX_TRANSACTIONS, 200);
  const categories = readTexts(
    raw.categories,
    MAX_CATEGORIES,
    MAX_CATEGORY_LENGTH,
  );
  return ids && categories && categories.length > 0
    ? { ids, categories }
    : null;
}

/** A list of distinct, non-blank texts, or null. */
function readTexts(raw: unknown, most: number, longest: number) {
  if (!Array.isArray(raw) || raw.length > most) return null;
  const texts = (raw as unknown[]).filter(
    (text): text is string =>
      typeof text === 'string' && text.trim() !== '' && text.length <= longest,
  );
  return texts.length === raw.length && new Set(texts).size === texts.length
    ? texts
    : null;
}
