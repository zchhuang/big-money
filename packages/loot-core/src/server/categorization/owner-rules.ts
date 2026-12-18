import * as db from '#server/db';
import { runRules } from '#server/transactions/transaction-rules';

/** What a rule would do: set this category, or something else (null). */
export type OwnerRule = { category: string | null };

/**
 * What the owner's rules would make of a transaction if they ran now. Rules
 * run when a transaction arrives, so this matters for a rule made since: the
 * row is the rule's to decide, not an AI's. Changes nothing.
 */
export function createOwnerRules() {
  let accounts = new Map<string, db.DbAccount>();

  return {
    /** Call once before a round of `decide`. */
    async refresh() {
      accounts = new Map((await db.getAccounts()).map(a => [a.id, a]));
    },
    /**
     * Null when no rule would categorize or split the transaction. Run anew
     * every time: a rule can read the notes, the payee's name and more, which
     * a transaction's fingerprint says nothing about.
     */
    async decide(id: string): Promise<OwnerRule | null> {
      const transaction = await db.getTransaction(id);
      // Without its category, so that what the rules set is not mistaken
      // for what the transaction already had.
      const after =
        transaction &&
        (await runRules({ ...transaction, category: null }, accounts));
      if (after?.subtransactions?.length) return { category: null };
      return after?.category ? { category: after.category } : null;
    },
  };
}
