// Name suggestions for payees the owner has not named (W11.3). As with
// categories, the app names bank transactions and the server decides here which
// of them may be asked about and what is said of them. Nothing is stored but
// the layer's own sealed cache: accepting a name is up to the app.
import { businessOf, nameOf, whyNoName, whyNotBusiness } from './merchants';
import type { BankTransaction, SkipReason } from './merchants';
import type { Failure, ItemAnswer, Provenance } from './models';
import { isRecord } from './providers/json';
import { startRound } from './round-log';
import type { InferenceService } from './service';

export const MAX_NAME_TRANSACTIONS = 100;

export type SuggestNamesResult = {
  /** By transaction. One that is missing was not asked about: see `stopped`. */
  answers: Record<string, ItemAnswer<string> | { kind: 'skipped' }>;
  stopped: Failure | null;
  provenance: Provenance | null;
  /** Names this round in the log. */
  round: string;
};

export function createSuggestNamesService(
  tasks: InferenceService,
  transactions: (ids: readonly string[]) => BankTransaction[],
) {
  return {
    /** Null for a request that is not one. */
    async suggestNames(raw: unknown): Promise<SuggestNamesResult | null> {
      const ids = readIds(raw);
      if (!ids) return null;
      // Before any record is opened: off means off.
      const isAnyName = tasks.refusal('suggest-any-names') === null;
      const task = isAnyName ? 'suggest-any-names' : 'suggest-names';
      const refused = tasks.refusal(task);
      const round = startRound({
        task,
        asked: ids.length,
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

      // As for categories: a name no one vouches for may reach the owner's own
      // model only, and `onlyFor` stops a round whose provider changed.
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
        return [{ id, name: item.business }];
      });
      const result = await tasks.runItems(
        task,
        asked.map(({ name }) => ({ name })),
        null,
        { onlyFor: provider },
      );
      round.finished(result, skipped);
      const answers = new Map<string, SuggestNamesResult['answers'][string]>(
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

function readIds(raw: unknown): string[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.transactions)) return null;
  const ids = raw.transactions as unknown[];
  return ids.length <= MAX_NAME_TRANSACTIONS &&
    ids.every(
      (id): id is string =>
        typeof id === 'string' && id.trim() !== '' && id.length <= 200,
    )
    ? ids
    : null;
}
