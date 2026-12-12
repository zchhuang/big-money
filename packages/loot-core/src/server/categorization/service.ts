import { v4 as uuidv4 } from 'uuid';

import { aqlQuery } from '#server/aql';
import { batchUpdateTransactions } from '#server/transactions';
import { createCategorizationReview } from '#shared/categorization/review';
import type { QueueItem } from '#shared/categorization/types';
import { q } from '#shared/query';
import { ungroupTransactions, updateTransaction } from '#shared/transactions';
import type { TransactionEntity } from '#types/models';

import { createAppReviewLedger } from './ledger';
import type { AppReviewTransaction } from './ledger';
import { openAppReviewState } from './storage';

/** Why a review action was refused, for the client to explain. */
export type ReviewErrorCode =
  | 'changed'
  | 'already-categorized'
  | 'not-eligible'
  | 'invalid-category'
  | 'no-suggestion'
  | 'pending'
  | 'invalid-split'
  | 'unknown';

export type ReviewQueueItem = QueueItem<AppReviewTransaction>;

export type ReviewQueue = {
  items: ReviewQueueItem[];
  /** The latest change the review can still undo. */
  undo: { batch: string; count: number; split: boolean } | null;
};

export type ReviewApproval = { id: string; category?: string };

export type ReviewBatchResult = {
  batch: string;
  applied: string[];
  failed: { id: string; error: ReviewErrorCode }[];
};

export type ReviewSplitLine = { amount: number; category: string };

export function reviewErrorCode(error: unknown): ReviewErrorCode {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('changed since')) return 'changed';
  if (message.includes('already categorized')) return 'already-categorized';
  if (message.includes('not eligible')) return 'not-eligible';
  if (message.includes('generate a suggestion')) return 'no-suggestion';
  if (message.includes('eligible category')) return 'invalid-category';
  if (message.includes('No current suggestion')) return 'no-suggestion';
  if (message.includes('No suggestion to reject')) return 'no-suggestion';
  if (message.includes('pending decision')) return 'pending';
  return 'unknown';
}

type ReviewServiceDeps = {
  /** The open budget's folder and the signed-in person's scope in it. */
  location: () => Promise<{ budgetDir: string; scope: string }>;
};

/**
 * The app's review queue (W3.1): the shared engine over this budget, with
 * feedback kept per person in the budget folder. Calls run one at a time so
 * two approvals cannot interleave their journal writes.
 */
export function createReviewService({ location }: ReviewServiceDeps) {
  let tail: Promise<unknown> = Promise.resolve();
  function serialize<R>(work: () => Promise<R>): Promise<R> {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  }

  /**
   * The engine over this budget. `ids` are read even when categorized, so a
   * row categorized elsewhere is reported as such, not as missing.
   */
  async function open(ids: string[] = []) {
    const { budgetDir, scope } = await location();
    const persistence = await openAppReviewState(budgetDir, scope);
    const ledger = createAppReviewLedger(() => [
      ...persistence.state.decisions.map(d => d.transactionId),
      ...ids,
    ]);
    const engine = createCategorizationReview(ledger, persistence);
    return { engine, ledger, persistence };
  }

  async function groupedTransaction(id: string) {
    const { data } = await aqlQuery(
      q('transactions')
        .filter({ id })
        .select('*')
        .options({ splits: 'grouped' }),
    );
    return ungroupTransactions(data as TransactionEntity[]);
  }

  /** The parts of a split the review made, if they are still exactly those. */
  async function madeSplit(parentId: string, made: Set<string>) {
    const transactions = await groupedTransaction(parentId);
    const parent = transactions.find(t => t.id === parentId);
    const children = transactions.filter(t => t.parent_id === parentId);
    const isIntact =
      !!parent?.is_parent &&
      children.length === made.size &&
      children.every(c => made.has(c.id));
    return isIntact ? children : null;
  }

  async function joinSplit(parentId: string, children: TransactionEntity[]) {
    await batchUpdateTransactions({
      deleted: children.map(c => ({ id: c.id })),
      updated: [{ id: parentId, is_parent: false }],
    });
  }

  function batchDecisions(
    persistence: Awaited<ReturnType<typeof open>>['persistence'],
    batch: string,
  ) {
    return persistence.state.decisions.filter(
      d => d.status === 'applied' && (d.batch ?? d.id) === batch,
    );
  }

  /** Whether a batch, and the split it made if any, can be undone as one. */
  async function canUndo(
    engine: Awaited<ReturnType<typeof open>>['engine'],
    decisions: { transactionId: string; splitParent?: string }[],
    batch: string,
  ) {
    if (!(await engine.canUndoBatch(batch))) return false;
    const parentId = decisions.find(d => d.splitParent)?.splitParent;
    return (
      !parentId ||
      (await madeSplit(
        parentId,
        new Set(decisions.map(d => d.transactionId)),
      )) !== null
    );
  }

  return {
    queue(): Promise<ReviewQueue> {
      return serialize(async () => {
        const { engine } = await open();
        // Finish any change an interruption left half done, then refresh
        // correction suggestions. The app has no local model.
        await engine.recover();
        await engine.suggest({ limit: 100 });
        const items = await engine.queue();
        const latest = engine.latestBatch();
        // Offer undo only when it would succeed as a whole.
        const isUndoable =
          !!latest && (await canUndo(engine, latest.decisions, latest.batch));
        return {
          items,
          undo:
            latest && isUndoable
              ? {
                  batch: latest.batch,
                  count: latest.decisions.length,
                  split: latest.decisions.some(d => d.splitParent),
                }
              : null,
        };
      });
    },

    /** Categorizes each item, as one batch: explicit category or suggestion. */
    approve(items: ReviewApproval[]): Promise<ReviewBatchResult> {
      return serialize(async () => {
        const { engine } = await open(items.map(item => item.id));
        const batch = uuidv4();
        const result: ReviewBatchResult = { batch, applied: [], failed: [] };
        for (const item of items) {
          try {
            await engine.approve(item.id, item.category, { batch });
            result.applied.push(item.id);
          } catch (error) {
            result.failed.push({ id: item.id, error: reviewErrorCode(error) });
          }
        }
        return result;
      });
    },

    reject(ids: string[]) {
      return serialize(async () => {
        const { engine } = await open();
        const failed: { id: string; error: ReviewErrorCode }[] = [];
        for (const id of ids) {
          try {
            await engine.reject(id);
          } catch (error) {
            failed.push({ id, error: reviewErrorCode(error) });
          }
        }
        return { failed };
      });
    },

    /**
     * Undoes a batch. A split the review made is joined back only when its
     * parts are exactly the ones it made and nothing else changed them.
     */
    undo(batch: string): Promise<{ undone: number; error?: ReviewErrorCode }> {
      return serialize(async () => {
        const { engine, persistence } = await open();
        const decisions = batchDecisions(persistence, batch);
        // All or nothing: check the categories and any split first.
        if (!(await canUndo(engine, decisions, batch))) {
          return { undone: 0, error: 'changed' };
        }
        let undone = 0;
        try {
          undone = (await engine.undoBatch(batch)).length;
        } catch (error) {
          return { undone, error: reviewErrorCode(error) };
        }
        const parentId = decisions.find(d => d.splitParent)?.splitParent;
        if (parentId) {
          const children = await madeSplit(
            parentId,
            new Set(decisions.map(d => d.transactionId)),
          );
          if (!children) return { undone, error: 'changed' };
          await joinSplit(parentId, children);
        }
        return { undone };
      });
    },

    /**
     * Splits an uncategorized transaction into categorized parts, as one
     * batch. Parts must add up to the amount; each is an explicit decision.
     */
    split(
      id: string,
      lines: ReviewSplitLine[],
    ): Promise<ReviewBatchResult | { error: ReviewErrorCode }> {
      return serialize(async () => {
        const { engine, ledger, persistence } = await open();
        const target = (await ledger.transactions()).find(t => t.id === id);
        const categories = await ledger.categories();
        if (!target?.eligible || target.parentId) {
          return { error: 'not-eligible' };
        }
        if (target.category) return { error: 'already-categorized' };
        if (
          lines.length < 2 ||
          lines.some(
            line =>
              !Number.isInteger(line.amount) ||
              line.amount === 0 ||
              // Every part has the sign of the whole, as the editor plans it.
              Math.sign(line.amount) !== Math.sign(target.amount) ||
              !categories.some(c => c.id === line.category),
          ) ||
          lines.reduce((sum, line) => sum + line.amount, 0) !== target.amount
        ) {
          return { error: 'invalid-split' };
        }

        const transactions = await groupedTransaction(id);
        const existing = transactions.find(t => t.id === id);
        if (!existing) return { error: 'not-eligible' };
        const childIds = lines.map(() => uuidv4());
        const { diff } = updateTransaction(transactions, {
          ...existing,
          // Parts start uncategorized; each category below is a journaled
          // decision, so it can be undone like any other.
          subtransactions: lines.map(
            (line, index) =>
              ({
                id: childIds[index],
                amount: line.amount,
                account: existing.account,
                date: existing.date,
              }) satisfies TransactionEntity,
          ),
        });
        await batchUpdateTransactions(diff);

        const batch = uuidv4();
        const result: ReviewBatchResult = { batch, applied: [], failed: [] };
        for (const [index, line] of lines.entries()) {
          try {
            await engine.approve(childIds[index], line.category, {
              batch,
              splitParent: id,
            });
            result.applied.push(childIds[index]);
          } catch (error) {
            result.failed.push({
              id: childIds[index],
              error: reviewErrorCode(error),
            });
          }
        }
        if (result.failed.length > 0) {
          // A split is one change: when a part cannot be categorized, put the
          // categories back and join the transaction again.
          for (const decision of batchDecisions(persistence, batch).reverse()) {
            await engine.undo(decision.id);
          }
          const children = await madeSplit(id, new Set(childIds));
          if (children) await joinSplit(id, children);
          return { error: result.failed[0].error };
        }
        return result;
      });
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
