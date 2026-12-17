import { v4 as uuidv4 } from 'uuid';

import { sha256Hex } from './sha256';
import type {
  AiAnswer,
  Decision,
  LocalModel,
  QueueItem,
  ReviewCategory,
  ReviewEntry,
  ReviewLedger,
  ReviewPersistence,
  ReviewTransaction,
  RuleVerdict,
  Suggestion,
} from './types';

/**
 * Identifies one version of a transaction. A suggestion or decision made for
 * one version is not applied to another.
 */
// Suggestions compare every applied decision against every queued row, so
// hashes of the same values are remembered (bounded) rather than recomputed.
const fingerprints = new Map<string, string>();

export function fingerprint(transaction: ReviewTransaction): string {
  // Category excluded: the journal compares it separately during apply/undo.
  const text = JSON.stringify([
    transaction.id,
    transaction.account,
    transaction.payee,
    transaction.merchant,
    transaction.amount,
    transaction.date,
    transaction.importedId,
  ]);
  let hash = fingerprints.get(text);
  if (hash === undefined) {
    if (fingerprints.size >= 10_000) fingerprints.clear();
    hash = sha256Hex(text);
    fingerprints.set(text, hash);
  }
  return hash;
}

function eligibleCategories(
  _transaction: ReviewTransaction,
  categories: ReviewCategory[],
) {
  // Refunds may use expense categories; reversals may use income categories.
  return categories;
}

function directionOf(transaction: ReviewTransaction) {
  return transaction.amount >= 0 ? 'income' : 'expense';
}

/** After this many unusable answers a model is not asked again unprompted. */
const MAX_ATTEMPTS = 5;

export type ApproveOptions = {
  /** Groups decisions made together so they can be undone together. */
  batch?: string;
  /** The split parent the review created for this decision. */
  splitParent?: string;
  /**
   * The category that was on screen when a suggestion was accepted. Another
   * one may have taken its place since, and is then not applied.
   */
  shown?: string;
  /** The person saw the suggestion and accepted it, not just pressed go. */
  seen?: boolean;
};

/**
 * The review engine shared by `actual categorize` and the app's review queue.
 * Suggestions never change the ledger; only approve and undo write, through a
 * write-ahead journal that `recover` resumes. An explicit choice of category
 * always wins over a suggestion, and an already categorized transaction is
 * never overwritten.
 */
export function createCategorizationReview<T extends ReviewTransaction>(
  ledger: ReviewLedger<T>,
  persistence: ReviewPersistence,
  model?: LocalModel,
  now = () => Date.now(),
) {
  const { state } = persistence;
  async function save() {
    await persistence.save();
  }
  function entry(transaction: ReviewTransaction): ReviewEntry {
    const hash = fingerprint(transaction);
    let saved = state.entries.find(e => e.transactionId === transaction.id);
    if (!saved) {
      saved = {
        transactionId: transaction.id,
        fingerprint: hash,
        state: 'pending',
        attempts: 0,
      };
      state.entries.push(saved);
    }
    if (saved.fingerprint !== hash) {
      saved.fingerprint = hash;
      saved.state = 'pending';
      saved.attempts = 0;
      delete saved.suggestion;
      delete saved.retryAt;
      delete saved.askedWith;
      delete saved.newCategory;
    }
    return saved;
  }
  function learned(
    transaction: ReviewTransaction,
    categories: ReviewCategory[],
    transactions: ReviewTransaction[],
  ): Suggestion | undefined {
    if (!transaction.payee) return;
    const latest = new Map<string, Decision>();
    for (const decision of state.decisions) {
      latest.set(decision.transactionId, decision);
    }
    const byId = new Map(transactions.map(t => [t.id, t]));
    const examples = [...latest.values()].filter(d => {
      const example = byId.get(d.transactionId);
      return (
        d.status === 'applied' &&
        !!example &&
        example.category === d.category &&
        fingerprint(example) === d.fingerprint &&
        d.account === transaction.account &&
        d.payee === transaction.payee &&
        d.direction === directionOf(transaction) &&
        categories.some(c => c.id === d.category)
      );
    });
    const distinct = new Set(examples.map(d => d.category));
    if (examples.length < 2 || distinct.size !== 1) return;
    const saved = state.entries.find(e => e.transactionId === transaction.id);
    if (saved?.dismissed?.includes(examples[0].category)) return;
    return {
      category: examples[0].category,
      confidence: 1,
      explanation: `Matches ${examples.length} approved corrections for this payee and account.`,
      source: 'correction',
    };
  }
  function validateSuggestion(
    saved: ReviewEntry,
    transaction: ReviewTransaction,
    categories: ReviewCategory[],
    transactions: ReviewTransaction[],
    /** Accepting takes what was shown, so it must not change meanwhile. */
    { isAccepting = false } = {},
  ) {
    if (!saved.suggestion || saved.state === 'rejected') return;
    // The person's own corrections come before what an AI said, including
    // corrections made after it.
    const correction =
      saved.suggestion.source === 'correction' ||
      (saved.suggestion.source === 'ai' && !isAccepting)
        ? learned(transaction, categories, transactions)
        : undefined;
    if (
      !categories.some(c => c.id === saved.suggestion?.category) ||
      (saved.suggestion.source === 'correction' &&
        correction?.category !== saved.suggestion.category)
    ) {
      saved.state = 'pending';
      delete saved.suggestion;
    } else if (correction) {
      saved.suggestion = correction;
    }
  }
  function retryLater(saved: ReviewEntry) {
    saved.state = 'retry';
    saved.attempts++;
    saved.retryAt =
      now() +
      Math.min(3_600_000, 30_000 * 2 ** Math.min(saved.attempts - 1, 7));
  }
  function turnDown(saved: ReviewEntry, suggestion?: Suggestion) {
    if (suggestion && !saved.dismissed?.includes(suggestion.category)) {
      saved.dismissed = [...(saved.dismissed ?? []), suggestion.category];
    }
  }
  /**
   * The person chose a category, so the suggestion has had its turn. It must
   * not come back if they clear the category later.
   */
  function settle(saved: ReviewEntry) {
    delete saved.newCategory;
    if (!saved.suggestion) return;
    // Corrections speak for themselves: they change as the person decides.
    if (saved.suggestion.source !== 'correction') {
      turnDown(saved, saved.suggestion);
    }
    saved.state = 'pending';
    delete saved.suggestion;
  }
  /**
   * The person asks again about a row they turned something down for. Only
   * what they turned down stays out, not every other category with it.
   */
  function reopen(saved: ReviewEntry) {
    turnDown(saved, saved.suggestion);
    for (const decision of state.decisions) {
      if (
        decision.transactionId === saved.transactionId &&
        decision.status === 'undone'
      ) {
        turnDown(saved, decision.suggestion);
      }
    }
    saved.state = 'pending';
    saved.attempts = 0;
    delete saved.suggestion;
    delete saved.retryAt;
  }
  /** What was turned down is left out of the question, so it is part of it. */
  function questionFor(saved: ReviewEntry, askedWith: string) {
    return saved.dismissed?.length
      ? `${askedWith} without ${[...saved.dismissed].sort().join(' ')}`
      : askedWith;
  }
  function requireShown(saved: ReviewEntry, shown?: string) {
    if (
      shown !== undefined &&
      saved.suggestion &&
      saved.suggestion.category !== shown
    ) {
      throw new Error('Another suggestion took the place of the one shown');
    }
  }
  async function current(id: string) {
    const tx = (await ledger.transactions()).find(tx => tx.id === id);
    if (!tx?.eligible) {
      throw new Error(
        'Transaction is missing or not eligible for category review',
      );
    }
    return tx;
  }
  async function undo(decisionId: string) {
    const decision = state.decisions.find(d => d.id === decisionId);
    if (!decision || !['applied', 'undoing'].includes(decision.status)) {
      throw new Error('No applied decision to undo');
    }
    const tx = await current(decision.transactionId);
    if (
      fingerprint(tx) !== decision.fingerprint ||
      tx.category !== decision.category
    ) {
      throw new Error(
        'Transaction changed since approval; preserving its current values',
      );
    }
    decision.status = 'undoing';
    await save();
    await ledger.setCategory(tx.id, decision.previous);
    if ((await current(tx.id)).category !== decision.previous) {
      throw new Error('Undo did not take effect');
    }
    decision.status = 'undone';
    const saved = entry(tx);
    saved.state = 'rejected';
    turnDown(saved, decision.suggestion);
    delete saved.suggestion;
    await save();
    return decision;
  }
  async function canUndoBatch(batch: string) {
    const decisions = state.decisions.filter(
      d => d.status === 'applied' && (d.batch ?? d.id) === batch,
    );
    if (decisions.length === 0) return false;
    const byId = new Map(
      (await ledger.transactions()).map(t => [t.id, t] as const),
    );
    return decisions.every(d => {
      const tx = byId.get(d.transactionId);
      return (
        !!tx && tx.category === d.category && fingerprint(tx) === d.fingerprint
      );
    });
  }
  return {
    async queue(): Promise<QueueItem<T>[]> {
      const transactions = await ledger.transactions();
      const categories = await ledger.categories();
      const queue = transactions
        .filter(t => t.eligible && !t.category)
        .map(transaction => {
          const saved = entry(transaction);
          validateSuggestion(saved, transaction, categories, transactions);
          return { ...transaction, ...saved };
        });
      await save();
      return queue;
    },
    async suggest({
      limit = 20,
      retry = false,
    }: { limit?: number; retry?: boolean } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new Error('Suggestion limit must be between 1 and 100');
      }
      const categories = await ledger.categories();
      const transactions = await ledger.transactions();
      const results: {
        transactionId: string;
        state: string;
        suggestion?: Suggestion;
      }[] = [];
      let attempts = 0;
      // Saved once at the end, and after each model call so slow work is not
      // lost: a queue of thousands must not rewrite the file per row.
      let isDirty = false;
      for (const tx of transactions.filter(t => t.eligible && !t.category)) {
        if (attempts >= limit) break;
        const known = state.entries.length;
        const before = JSON.stringify(
          state.entries.find(e => e.transactionId === tx.id),
        );
        const saved = entry(tx);
        if (state.entries.length !== known) isDirty = true;
        const allowed = eligibleCategories(tx, categories);
        validateSuggestion(saved, tx, allowed, transactions);
        if (JSON.stringify(saved) !== before) isDirty = true;
        if (saved.state === 'rejected' || saved.state === 'suggested') {
          continue;
        }
        const correction = learned(tx, allowed, transactions);
        if (
          !correction &&
          !retry &&
          (saved.state === 'abstained' ||
            (saved.state === 'retry' &&
              (saved.attempts >= MAX_ATTEMPTS || (saved.retryAt ?? 0) > now())))
        ) {
          continue;
        }
        if (correction || model) attempts++;
        try {
          const proposal = correction ?? (await model?.suggest(tx, allowed));
          if (
            proposal &&
            (!allowed.some(c => c.id === proposal.category) ||
              proposal.confidence === undefined ||
              !Number.isFinite(proposal.confidence) ||
              proposal.confidence < 0 ||
              proposal.confidence > 1 ||
              proposal.explanation.length > 240)
          ) {
            throw new Error('Invalid category suggestion');
          }
          if (proposal) {
            saved.suggestion = proposal;
            saved.state = 'suggested';
            delete saved.retryAt;
            delete saved.newCategory;
          } else {
            saved.state = model ? 'abstained' : 'pending';
          }
        } catch {
          // Model failures are represented as retryable queue entries, never
          // serialized errors that could echo transaction text or prompts.
          retryLater(saved);
        }
        if (model && !correction) {
          await save();
          isDirty = false;
        } else {
          isDirty = true;
        }
        results.push({
          transactionId: tx.id,
          state: saved.state,
          suggestion: saved.suggestion,
        });
      }
      if (isDirty) await save();
      return results;
    },
    /**
     * What an AI may be asked about: uncategorized transactions with nothing
     * to suggest from the person's own corrections, that were not dismissed,
     * not answered before, and not failing too often or too recently.
     * `askedWith` names the model and categories: what got no answer is open
     * again once they change. With `isAskedAgain` the person pressed for an
     * answer, so what they dismissed or undid is open again too. Otherwise a
     * category to add that is still `offered` (its key) stands: adding one of
     * several must not take the others away.
     */
    async openForAi(
      askedWith: string,
      isCandidate: (transaction: T) => boolean = () => true,
      {
        isAskedAgain = false,
        offered = new Set(),
      }: { isAskedAgain?: boolean; offered?: ReadonlySet<string> } = {},
    ): Promise<QueueItem<T>[]> {
      const transactions = await ledger.transactions();
      const categories = await ledger.categories();
      let isReopened = false;
      const open = transactions
        .filter(t => t.eligible && !t.category && isCandidate(t))
        .flatMap(transaction => {
          const saved = entry(transaction);
          if (isAskedAgain && saved.state === 'rejected') {
            reopen(saved);
            isReopened = true;
          }
          validateSuggestion(saved, transaction, categories, transactions);
          if (
            (saved.state === 'abstained' || saved.state === 'retry') &&
            saved.askedWith !== questionFor(saved, askedWith) &&
            (isAskedAgain ||
              !saved.newCategory ||
              !offered.has(saved.newCategory))
          ) {
            saved.state = 'pending';
            saved.attempts = 0;
            delete saved.retryAt;
            // `newCategory` stays until there is another answer.
            isReopened = true;
          }
          const isOpen =
            (saved.state === 'pending' || saved.state === 'retry') &&
            saved.attempts < MAX_ATTEMPTS &&
            (saved.retryAt ?? 0) <= now() &&
            !learned(transaction, categories, transactions);
          return isOpen ? [{ ...transaction, ...saved }] : [];
        });
      // The answer is recorded against what is saved.
      if (isReopened) await save();
      return open;
    },
    /**
     * Keeps an AI's answers as suggestions, of a category or of one to add,
     * and returns how many it made. The
     * ledger is never touched, and an answer about a transaction that was
     * categorized, changed or decided since it was asked about is dropped.
     */
    async recordAi(answers: AiAnswer[], askedWith: string): Promise<number> {
      const transactions = await ledger.transactions();
      const categories = await ledger.categories();
      const byId = new Map(transactions.map(t => [t.id, t]));
      let made = 0;
      for (const { transactionId, fingerprint: asked, answer } of answers) {
        const tx = byId.get(transactionId);
        if (!tx?.eligible || tx.category || fingerprint(tx) !== asked) continue;
        const saved = entry(tx);
        if (
          !['pending', 'retry'].includes(saved.state) ||
          learned(tx, categories, transactions)
        ) {
          continue;
        }
        saved.askedWith = questionFor(saved, askedWith);
        delete saved.newCategory;
        if (
          answer.kind === 'invalid' ||
          (answer.kind === 'category' &&
            !categories.some(c => c.id === answer.category))
        ) {
          retryLater(saved);
        } else if (answer.kind === 'new-category') {
          saved.state = 'abstained';
          if (!state.declinedCategories?.includes(answer.key)) {
            saved.newCategory = answer.key;
            made++;
          }
        } else if (
          answer.kind === 'abstained' ||
          saved.dismissed?.includes(answer.category)
        ) {
          saved.state = 'abstained';
        } else {
          saved.state = 'suggested';
          saved.suggestion = {
            category: answer.category,
            explanation: `Suggested by ${answer.model}.`,
            source: 'ai',
            model: answer.model,
            promptVersion: answer.version,
          };
          delete saved.retryAt;
          made++;
        }
      }
      await save();
      return made;
    },
    /**
     * Offers what the person's rules say, before anything else suggested, and
     * returns how many rows that changed. What was turned down for a row is
     * not offered for it again, and a rule that sets no category leaves the row without a suggestion.
     */
    async offerRules(verdicts: RuleVerdict[]): Promise<number> {
      const byId = new Map((await ledger.transactions()).map(t => [t.id, t]));
      const categories = await ledger.categories();
      let changed = 0;
      for (const { transactionId, fingerprint: seen, category } of verdicts) {
        const tx = byId.get(transactionId);
        if (!tx?.eligible || tx.category || fingerprint(tx) !== seen) continue;
        const saved = entry(tx);
        const before = saved.suggestion;
        if (saved.state === 'rejected') continue;
        if (
          category &&
          categories.some(c => c.id === category) &&
          !saved.dismissed?.includes(category)
        ) {
          if (before?.source === 'rule' && before.category === category) {
            continue;
          }
          saved.state = 'suggested';
          delete saved.newCategory;
          saved.suggestion = {
            category,
            confidence: 1,
            explanation: 'One of your rules sets this category.',
            source: 'rule',
          };
          changed++;
        } else if (before && before.source !== 'correction') {
          saved.state = 'pending';
          delete saved.suggestion;
          changed++;
        }
      }
      if (changed > 0) await save();
      return changed;
    },
    /**
     * Takes back the suggestions from these sources, of these transactions or
     * all, without dismissing them. Returns how many there were.
     */
    async withdraw(
      sources: ReadonlyArray<Suggestion['source']>,
      ids?: ReadonlySet<string>,
    ): Promise<number> {
      const withdrawn = state.entries.filter(
        e =>
          e.state === 'suggested' &&
          e.suggestion &&
          sources.includes(e.suggestion.source) &&
          (!ids || ids.has(e.transactionId)),
      );
      for (const saved of withdrawn) {
        saved.state = 'pending';
        delete saved.suggestion;
      }
      const toAdd = sources.includes('ai')
        ? state.entries.filter(
            e => e.newCategory && (!ids || ids.has(e.transactionId)),
          )
        : [];
      for (const saved of toAdd) {
        saved.state = 'pending';
        delete saved.newCategory;
      }
      const count = withdrawn.length + toAdd.length;
      if (count > 0) await save();
      return count;
    },
    /** The person does not want this standard category: no AI offers it again. */
    async declineCategory(key: string) {
      state.declinedCategories = [
        ...new Set([...(state.declinedCategories ?? []), key]),
      ];
      for (const saved of state.entries) {
        if (saved.newCategory === key) delete saved.newCategory;
      }
      await save();
    },
    async approve(id: string, categoryId?: string, options?: ApproveOptions) {
      if (
        state.decisions.some(
          d =>
            d.transactionId === id &&
            ['applying', 'undoing'].includes(d.status),
        )
      ) {
        throw new Error(
          'Recover the pending decision before approving another change',
        );
      }
      const tx = await current(id);
      const saved = entry(tx);
      if (tx.category) {
        throw new Error(
          'Transaction already categorized; explicit decisions are preserved',
        );
      }
      const categories = await ledger.categories();
      validateSuggestion(saved, tx, categories, await ledger.transactions(), {
        isAccepting: true,
      });
      await save();
      const category = categoryId ?? saved.suggestion?.category;
      if (
        !category ||
        !eligibleCategories(tx, categories).some(c => c.id === category)
      ) {
        throw new Error(
          'Choose an eligible category or generate a suggestion first',
        );
      }
      if (!categoryId && saved.state !== 'suggested') {
        throw new Error('No current suggestion to approve');
      }
      if (!categoryId) requireShown(saved, options?.shown);
      const decision: Decision = {
        id: uuidv4(),
        transactionId: id,
        account: tx.account,
        payee: tx.payee,
        direction: directionOf(tx),
        previous: tx.category,
        category,
        fingerprint: fingerprint(tx),
        // Credit goes to a suggestion only when it was accepted as is; an
        // explicit pick is the person's own, even when it agrees.
        suggestion: categoryId === undefined ? saved.suggestion : undefined,
        status: 'applying',
        createdAt: new Date(now()).toISOString(),
        ...(options?.batch !== undefined && { batch: options.batch }),
        ...(options?.splitParent !== undefined && {
          splitParent: options.splitParent,
        }),
        ...(options?.seen && { seen: true }),
      };
      // Write-ahead journal survives a crash between the ledger update and
      // recording its success. A repair command resumes only guarded writes.
      state.decisions.push(decision);
      await save();
      await ledger.setCategory(id, category);
      const updated = await current(id);
      if (updated.category !== category) {
        throw new Error(
          'Category update did not take effect; inspect the pending decision',
        );
      }
      decision.status = 'applied';
      settle(saved);
      await save();
      return decision;
    },
    async reject(id: string, shown?: string) {
      const saved = state.entries.find(e => e.transactionId === id);
      if (!saved || saved.state !== 'suggested') {
        throw new Error('No suggestion to reject');
      }
      requireShown(saved, shown);
      saved.state = 'rejected';
      turnDown(saved, saved.suggestion);
      await save();
      return { transactionId: id, state: saved.state };
    },
    undo,
    /**
     * The most recent batch that still has applied decisions, or null. A
     * decision made without a batch is its own batch.
     */
    latestBatch(): { batch: string; decisions: Decision[] } | null {
      const applied = state.decisions.filter(d => d.status === 'applied');
      const last = applied[applied.length - 1];
      if (!last) return null;
      const batch = last.batch ?? last.id;
      return {
        batch,
        decisions: applied.filter(d => (d.batch ?? d.id) === batch),
      };
    },
    /**
     * Whether every applied decision of a batch can still be undone: each
     * transaction keeps the values the review gave it.
     */
    canUndoBatch,
    /**
     * Undoes every applied decision of a batch, newest first, or none of them
     * when any transaction changed since.
     */
    async undoBatch(batch: string) {
      const decisions = state.decisions
        .filter(d => d.status === 'applied' && (d.batch ?? d.id) === batch)
        .reverse();
      if (decisions.length === 0) {
        throw new Error('No applied decisions to undo');
      }
      if (!(await canUndoBatch(batch))) {
        throw new Error(
          'Transaction changed since approval; preserving its current values',
        );
      }
      const undone: Decision[] = [];
      for (const decision of decisions) {
        undone.push(await undo(decision.id));
      }
      return undone;
    },
    async recover() {
      const results: { decisionId: string; state: string }[] = [];
      for (const decision of state.decisions.filter(d =>
        ['applying', 'undoing'].includes(d.status),
      )) {
        const tx = (await ledger.transactions()).find(
          transaction => transaction.id === decision.transactionId,
        );
        if (!tx?.eligible || fingerprint(tx) !== decision.fingerprint) {
          decision.status = 'conflicted';
          await save();
          results.push({ decisionId: decision.id, state: 'conflict' });
          continue;
        }
        const target =
          decision.status === 'applying'
            ? decision.category
            : decision.previous;
        const previous =
          decision.status === 'applying'
            ? decision.previous
            : decision.category;
        if (tx.category !== target && tx.category !== previous) {
          decision.status = 'conflicted';
          await save();
          results.push({ decisionId: decision.id, state: 'conflict' });
          continue;
        }
        if (target && !(await ledger.categories()).some(c => c.id === target)) {
          decision.status = 'conflicted';
          await save();
          results.push({ decisionId: decision.id, state: 'conflict' });
          continue;
        }
        if (tx.category !== target) await ledger.setCategory(tx.id, target);
        if ((await current(tx.id)).category !== target) {
          throw new Error('Recovery did not take effect');
        }
        decision.status = decision.status === 'applying' ? 'applied' : 'undone';
        const saved = entry(tx);
        if (decision.status === 'applied') {
          settle(saved);
        } else {
          saved.state = 'rejected';
          turnDown(saved, decision.suggestion);
          delete saved.suggestion;
        }
        await save();
        results.push({ decisionId: decision.id, state: decision.status });
      }
      return results;
    },
    history() {
      return state.decisions;
    },
  };
}

export type CategorizationReview<
  T extends ReviewTransaction = ReviewTransaction,
> = ReturnType<typeof createCategorizationReview<T>>;
