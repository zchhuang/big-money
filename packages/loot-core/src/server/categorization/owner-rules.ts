import * as db from '#server/db';
import { getRules, runRules } from '#server/transactions/transaction-rules';

/** What a rule would do: set this category, or something else (null). */
export type OwnerRule = { category: string | null };

/**
 * What the owner's rules would make of a transaction if they ran now. Rules run when a transaction arrives, so this matters for a
 * rule made since: the row is the rule's to decide, not an AI's. Changes
 * nothing.
 */
export function createOwnerRules() {
  // Running rules is slow next to a lookup, and a queue is read often. A
  // verdict holds for one version of the row under one set of rules.
  const verdicts = new Map<string, OwnerRule | null>();
  let rulesSeen = '';

  return {
    /** Call once before a round of `decide`. */
    refresh() {
      const rules = JSON.stringify(getRules().map(rule => rule.serialize()));
      if (rules !== rulesSeen) verdicts.clear();
      rulesSeen = rules;
    },
    /** Null when no rule would categorize or split the transaction. */
    async decide(row: {
      id: string;
      fingerprint: string;
    }): Promise<OwnerRule | null> {
      const known = verdicts.get(row.fingerprint);
      if (known !== undefined) return known;
      const transaction = await db.getTransaction(row.id);
      const after = transaction && (await runRules(transaction));
      const verdict = after?.subtransactions?.length
        ? { category: null }
        : after?.category
          ? { category: after.category }
          : null;
      verdicts.set(row.fingerprint, verdict);
      return verdict;
    },
  };
}
