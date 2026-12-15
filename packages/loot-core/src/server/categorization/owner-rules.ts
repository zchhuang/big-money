import * as db from '#server/db';
import { getRules, runRules } from '#server/transactions/transaction-rules';

/**
 * Whether the owner's rules would categorize a transaction, or split it, if
 * they ran now. Rules run when a transaction arrives, so this matters for a
 * rule made since: the row is the rule's to decide, not an AI's. Changes
 * nothing.
 */
export function createOwnerRules() {
  // Running rules is slow next to a lookup, and a queue is read often. A
  // verdict holds for one version of the row under one set of rules.
  const verdicts = new Map<string, boolean>();
  let rulesSeen = '';

  return {
    /** Call once before a round of `decide`. */
    refresh() {
      const rules = JSON.stringify(getRules().map(rule => rule.serialize()));
      if (rules !== rulesSeen) verdicts.clear();
      rulesSeen = rules;
    },
    async decide(row: { id: string; fingerprint: string }): Promise<boolean> {
      const known = verdicts.get(row.fingerprint);
      if (known !== undefined) return known;
      const transaction = await db.getTransaction(row.id);
      const after = transaction && (await runRules(transaction));
      const isDecided =
        !!after && (!!after.category || !!after.subtransactions?.length);
      verdicts.set(row.fingerprint, isDecided);
      return isDecided;
    },
  };
}
