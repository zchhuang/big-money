import * as db from '#server/db';
import { getPayeesSetByRules } from '#server/transactions/transaction-rules';
import { namesAnyone } from '#shared/bank-names';
import type { AiFailure, AiNames, PayeeEntity } from '#types/models';

import { getForgettableBankNames } from './bank-names';

// Names the AI suggests for payees that still go by the bank's wording (W11,
// docs/big-money/INFERENCE.md). Nothing is changed or kept here: the owner
// picks from the list, and `payees-apply-names` does the rest.

export type PayeeNameSuggestion = {
  name: string;
  /** The payees that would go by it: several stores can be one business. */
  payees: Array<{ id: PayeeEntity['id']; name: string; bankNames: string[] }>;
};

/** Why a payee that goes by the bank's wording got no name. */
export type NameLeftReason =
  /** The AI did not know. */
  | 'unsure'
  /** The server did not ask, which Settings can change. */
  | 'withheld'
  /** The AI stopped before it. */
  | 'stopped'
  /** No transaction from a linked bank, so there is nothing to ask about. */
  | 'not-bank'
  /** A check, transfer or payment to anyone: only given a name on screen. */
  | 'names-anyone'
  | 'dismissed';

export type PayeeNameSuggestions = {
  suggestions: PayeeNameSuggestion[];
  /** Payees without one, but for those the AI says are called right already. */
  left: Array<{ id: PayeeEntity['id']; why: NameLeftReason }>;
  /** Why the AI stopped answering, or null. */
  stopped: AiFailure | null;
};

const DISMISSED_PREFIX = 'dismissed-payee-name:';
const BANK_PREFIX = 'big-money:';
/** As many as the server takes at once. */
const MOST_AT_ONCE = 100;

/**
 * The payees still called what the bank calls them, with those names. One that
 * a rule gives to transactions was named by the owner, or by a suggestion they
 * took.
 */
export async function getUnnamedPayees(): Promise<
  Map<PayeeEntity['id'], { name: string; bankNames: string[] }>
> {
  const named = getPayeesSetByRules();
  const payees = (await db.getPayees()).filter(
    payee => payee.transfer_acct == null && !named.has(payee.id),
  );
  const bankNames = await getForgettableBankNames(payees.map(({ id }) => id));
  return new Map(
    payees.flatMap(({ id, name }) => {
      const names = bankNames.get(id);
      return names ? [[id, { name, bankNames: names }] as const] : [];
    }),
  );
}

/** Payees whose suggestion the owner dismissed: they keep their names. */
export async function getDismissedPayees(): Promise<Array<PayeeEntity['id']>> {
  const rows = await db.all<Pick<db.DbPreference, 'id'>>(
    `SELECT id FROM preferences WHERE id LIKE ? AND value = 'true'`,
    [`${DISMISSED_PREFIX}%`],
  );
  return rows.map(({ id }) => id.slice(DISMISSED_PREFIX.length));
}

/**
 * Asks for names. With `isUnseen` they will be used without being looked at
 * first, so payees that can stand for different people are not asked about.
 */
export async function suggestPayeeNames(
  ask: (
    transactions: string[],
  ) => Promise<{ data: AiNames } | { error: string }>,
  { isUnseen = false }: { isUnseen?: boolean } = {},
): Promise<PayeeNameSuggestions> {
  const result: PayeeNameSuggestions = {
    suggestions: [],
    left: [],
    stopped: null,
  };
  const unnamed = await getUnnamedPayees();
  function leave(id: PayeeEntity['id'], why: NameLeftReason) {
    unnamed.delete(id);
    result.left.push({ id, why });
  }
  for (const id of await getDismissedPayees()) {
    if (unnamed.has(id)) leave(id, 'dismissed');
  }
  if (isUnseen) {
    for (const [id, { name, bankNames }] of [...unnamed]) {
      if ([name, ...bankNames].some(namesAnyone)) leave(id, 'names-anyone');
    }
  }
  // The newest bank transaction of each stands for it. A derived row (an
  // opening, a fee) has a second colon and the server does not know it.
  const rows = await db.all<{ payee: string; importedId: string | null }>(
    `SELECT payee, imported_id AS importedId
       FROM v_transactions_internal_alive
      WHERE payee IS NOT NULL
        AND imported_payee IS NOT NULL
        AND (imported_id IS NULL OR imported_id NOT LIKE 'big-money:%:%')
      ORDER BY date DESC, id`,
  );
  const payeeByTransaction = new Map<string, PayeeEntity['id']>();
  const seen = new Set<PayeeEntity['id']>();
  const elsewhere = new Set<PayeeEntity['id']>();
  for (const { payee, importedId } of rows) {
    if (!unnamed.has(payee) || seen.has(payee)) continue;
    if (!importedId?.startsWith(BANK_PREFIX)) {
      elsewhere.add(payee);
      continue;
    }
    seen.add(payee);
    payeeByTransaction.set(importedId.slice(BANK_PREFIX.length), payee);
  }
  for (const id of elsewhere) if (!seen.has(id)) leave(id, 'not-bank');

  const byName = new Map<string, PayeeNameSuggestion>();
  const asked = [...payeeByTransaction];
  // Without any, one empty question still says whether the AI can be used.
  for (let start = 0; start === 0 || start < asked.length;) {
    const batch = asked.slice(start, start + MOST_AT_ONCE);
    start += MOST_AT_ONCE;
    const reply = await ask(batch.map(([id]) => id));
    if ('error' in reply) {
      result.stopped = { reason: 'no-server', problem: reply.error };
      break;
    }
    for (const [transaction, id] of batch) {
      const payee = unnamed.get(id);
      const answer = reply.data.answers[transaction];
      if (!payee || !answer) continue;
      seen.delete(id);
      if (answer.kind === 'skipped') {
        leave(id, 'withheld');
      } else if (answer.kind !== 'answer') {
        leave(id, 'unsure');
      } else if (answer.value !== payee.name) {
        const key = answer.value.toLowerCase();
        const suggestion = byName.get(key) ?? {
          name: answer.value,
          payees: [],
        };
        suggestion.payees.push({ id, ...payee });
        byName.set(key, suggestion);
      }
    }
    result.stopped = reply.data.stopped;
    if (result.stopped) break;
  }
  for (const id of seen) leave(id, 'stopped');
  result.suggestions = [...byName.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return result;
}
