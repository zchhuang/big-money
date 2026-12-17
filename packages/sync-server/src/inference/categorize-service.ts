// Category suggestions for the app's Review screen (W11 M2). The app names
// bank transactions and its category names; which of those transactions may be
// asked about, and what is said of them, is decided here. Nothing is stored
// about them: a suggestion lives in the app's review feedback.
import { businessOf, nameOf, whyNoName, whyNotBusiness } from './merchants';
import type { BankTransaction, SkipReason } from './merchants';
import type { Failure, ItemAnswer, Provenance } from './models';
import { isRecord } from './providers/json';
import { startRound } from './round-log';
import type { InferenceService } from './service';

export const MAX_TRANSACTIONS = 100;
const MAX_CATEGORIES = 300;
const MAX_ADDABLE = 50;
const MAX_CATEGORY_LENGTH = 200;

export type CategorizeResult = {
  /** By transaction. One that is missing was not asked about: see `stopped`. */
  answers: Record<string, ItemAnswer<string> | { kind: 'skipped' }>;
  stopped: Failure | null;
  provenance: Provenance | null;
  /** Names this round in the log. */
  round: string;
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
      const { ids, categories, addable } = request;
      // Before any record is opened: off means off.
      const isAnyName = tasks.refusal('categorize-names') === null;
      const task = isAnyName ? 'categorize-names' : 'categorize';
      const refused = tasks.refusal(task);
      const round = startRound({
        task,
        asked: ids.length,
        categories: categories.length,
      });
      if (refused) {
        round.refused(refused);
        return {
          answers: {},
          stopped: refused,
          provenance: null,
          round: round.id,
        };
      }

      // A name no one vouches for may reach the owner's own model only. If the
      // provider changes before a batch leaves, `onlyFor` stops it.
      const provider = tasks.provider();
      const recognizedOnly = provider !== 'local';
      const found = new Map(transactions(ids).map(t => [t.id, t]));
      const skipped: SkipReason[] = [];
      const asked = ids.flatMap(id => {
        const transaction = found.get(id);
        const item =
          transaction &&
          (isAnyName
            ? nameOf(transaction)
            : businessOf(transaction, { recognizedOnly }));
        if (!item) {
          skipped.push(
            !transaction
              ? 'not-on-record'
              : isAnyName
                ? whyNoName(transaction)
                : (whyNotBusiness(transaction, { recognizedOnly }) ??
                  'no-name'),
          );
          return [];
        }
        return [{ id, item }];
      });
      const result = await tasks.runItems(
        task,
        asked.map(({ item }) => item),
        { categories, addable },
        { onlyFor: provider },
      );
      round.finished(result, skipped);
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
        round: round.id,
      };
    },
  };
}

function readRequest(
  raw: unknown,
): { ids: string[]; categories: string[]; addable: string[] } | null {
  if (!isRecord(raw)) return null;
  const ids = readTexts(raw.transactions, MAX_TRANSACTIONS, 200);
  const categories = readTexts(
    raw.categories,
    MAX_CATEGORIES,
    MAX_CATEGORY_LENGTH,
  );
  // An app from before it could be sent leaves it out.
  const addable = readTexts(
    raw.addable ?? [],
    MAX_ADDABLE,
    MAX_CATEGORY_LENGTH,
  );
  // Two budget rows can come from one bank transaction. Two categories of one
  // name cannot be told apart, which the app sees to.
  return ids &&
    categories &&
    addable &&
    categories.length > 0 &&
    new Set([...categories, ...addable]).size ===
      categories.length + addable.length
    ? { ids, categories, addable }
    : null;
}

/** A list of non-blank texts, or null. */
function readTexts(raw: unknown, most: number, longest: number) {
  if (!Array.isArray(raw) || raw.length > most) return null;
  const texts = (raw as unknown[]).filter(
    (text): text is string =>
      typeof text === 'string' && text.trim() !== '' && text.length <= longest,
  );
  return texts.length === raw.length ? texts : null;
}
