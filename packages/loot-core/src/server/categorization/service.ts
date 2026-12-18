import { v4 as uuidv4 } from 'uuid';

import { logger } from '#platform/server/log';
import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { runMutator } from '#server/mutators';
import { batchUpdateTransactions } from '#server/transactions';
import { appendUndoAction } from '#server/undo';
import { createCategorizationReview } from '#shared/categorization/review';
import { sha256Hex } from '#shared/categorization/sha256';
import type {
  AiAnswer,
  QueueItem,
  RuleVerdict,
  Suggestion,
} from '#shared/categorization/types';
import { q } from '#shared/query';
import { ungroupTransactions, updateTransaction } from '#shared/transactions';
import type {
  AiAppReport,
  AiCategories,
  AiFailure,
  AiSettings,
  TransactionEntity,
} from '#types/models';

import { isAutomaticOn, recordRun, undoAutomatic } from './automatic';
import type { AppliedKind, AppliedReason } from './automatic';
import { recordJournal, restoreJournal } from './journal-undo';
import type { JournalRecord } from './journal-undo';
import { createAppReviewLedger } from './ledger';
import type { AppReviewTransaction } from './ledger';
import { createOwnerRules } from './owner-rules';
import { forgetCategories, saveCategories } from './saved-categories';
import type { SavedCategory } from './saved-categories';
import { readAddableCategories } from './standard-set';
import { openAppReviewState } from './storage';

/** Why a review action was refused, for the client to explain. */
export type ReviewErrorCode =
  | 'changed'
  | 'already-categorized'
  | 'not-eligible'
  | 'invalid-category'
  | 'no-suggestion'
  | 'suggestion-changed'
  | 'pending'
  | 'invalid-split'
  | 'unknown';

export type ReviewQueueItem = QueueItem<AppReviewTransaction>;

export type ReviewQueue = {
  items: ReviewQueueItem[];
  /** The latest change the review can still undo. */
  undo: { batch: string; count: number; split: boolean } | null;
};

/** A suggestion, by the category that was on screen. */
export type ReviewShown = { id: string; shown: string };
/** An explicit choice, or a suggestion accepted as it was shown. */
export type ReviewApproval = { id: string; category: string } | ReviewShown;

export type ReviewBatchResult = {
  batch: string;
  applied: string[];
  failed: { id: string; error: ReviewErrorCode }[];
  /** Merchants whose next transactions are categorized without asking. */
  saved: SavedCategory[];
};

export type ReviewSplitLine = { amount: number; category: string };

/** One round of asking the AI about what is in the queue. */
export type ReviewAiPass = {
  /** Suggestions that came or went: the queue should be read again. */
  changed: number;
  /** More transactions wait to be asked about. */
  hasMore: boolean;
  /** Why the AI could not answer, or null. `off` also when it never was on. */
  stopped: AiFailure | null;
};

/** As many as the server takes at once. */
const AI_ROWS = 100;
const AI_CATEGORIES = 300;
/** A derived row (an opening, a fee) has a second colon and no record. */
const BANK_ROW = /^big-money:([^:]+)$/;

/** The server's ID for a row that came from a bank, or null. */
function bankTransactionId(importedId?: string): string | null {
  return importedId?.match(BANK_ROW)?.[1] ?? null;
}

/** A stop as the server's log takes it; its own codes pass, others do not. */
function stopCode(stopped: AiFailure | null): AiAppReport['stopped'] {
  if (!stopped) return null;
  if (stopped.problem === 'too-many-categories') return stopped.problem;
  switch (stopped.reason) {
    case 'off':
    case 'not-allowed':
    case 'rate-limited':
    case 'invalid-output':
    case 'no-server':
      return stopped.reason;
    default:
      return 'unavailable';
  }
}

export function reviewErrorCode(error: unknown): ReviewErrorCode {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('changed since')) return 'changed';
  if (message.includes('took the place')) return 'suggestion-changed';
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
  /** The server's model layer. Left out, no AI is ever asked. */
  ai?: {
    settings: () => Promise<{ data: AiSettings } | { error: string }>;
    categories: (request: {
      transactions: string[];
      categories: string[];
      addable: string[];
    }) => Promise<{ data: AiCategories } | { error: string }>;
    /** Counts for the server's log. Must not throw or be waited for. */
    report?: (report: AiAppReport) => void;
  };
};

/**
 * The app's review queue (W3.1): the shared engine over this budget, with
 * feedback kept per person in the budget folder. Calls run one at a time so
 * two approvals cannot interleave their journal writes.
 */
export function createReviewService({ location, ai }: ReviewServiceDeps) {
  const ownerRules = createOwnerRules();
  // Versions of rows the server will not ask this provider about, with what
  // the owner lets it send (a person,
  // a transfer, a name Google may not be sent),
  // so that they do not stand in the way of the rest. Until the next start.
  const skippedByServer = new Set<string>();
  const skipKey = (settings: AiSettings, fingerprint: string) =>
    `${settings.provider} ${settings.sendAllNames ? 'all' : 'some'} ${fingerprint}`;
  // Review asks again after every change in the budget: what came to nothing
  // twice in a row is told once.
  let lastIdleReport = '';
  function reportAsked(report: Omit<AiAppReport, 'step'>) {
    if (report.waiting === 0 || report.stopped === 'off') {
      const text = JSON.stringify(report);
      if (report.trigger === 'review' && text === lastIdleReport) return;
      lastIdleReport = text;
    } else {
      lastIdleReport = '';
    }
    ai?.report?.({ step: 'asked', ...report });
  }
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
    return { engine, ledger, persistence, scope, budgetDir };
  }

  /**
   * Makes the app's undo and redo take what the journal holds about these
   * transactions back and forth with their categories, so a choice undone
   * is not still counted, and a suggestion dismissed comes back. Only for
   * the budget and person it was recorded for.
   */
  function followAppUndo(
    where: { budgetDir: string; scope: string },
    ids: ReadonlySet<string>,
    before: JournalRecord,
    after: JournalRecord,
  ) {
    const put = (record: JournalRecord) =>
      serialize(async () => {
        const current = await location();
        if (
          current.scope !== where.scope ||
          current.budgetDir !== where.budgetDir
        ) {
          return;
        }
        const persistence = await openAppReviewState(
          current.budgetDir,
          current.scope,
        );
        restoreJournal(persistence.state, ids, record);
        await persistence.save();
      });
    appendUndoAction({ undo: () => put(before), redo: () => put(after) });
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

  /** What the owner's rules say, unless they turned that down for this row. */
  async function ruleFor({ id, dismissed }: ReviewQueueItem) {
    const rule = await ownerRules.decide(id);
    return rule?.category && dismissed?.includes(rule.category) ? null : rule;
  }

  /** What to ask about next, after the owner's rules had their say. */
  async function nextForAi(
    settings: AiSettings,
    only: readonly string[] | undefined,
    isAskedAgain: boolean,
  ) {
    const { engine, ledger, persistence, scope } = await open();
    const categories = await ledger.categories();
    const declined = persistence.state.declinedCategories ?? [];
    const addable = new Map(
      (await readAddableCategories())
        .filter(({ key }) => !declined.includes(key))
        .map(({ key, name }) => [name, key]),
    );
    const askedWith = sha256Hex(
      JSON.stringify([
        settings.provider,
        settings.provider === 'local'
          ? settings.localModel
          : settings.geminiModel,
        categories.map(({ id, name }) => `${id} ${name}`).sort(),
        [...addable.values()],
        // Another name may be sent then, so what got no answer is open again.
        ...(settings.sendAllNames ? ['all-names'] : []),
      ]),
    );
    await ownerRules.refresh();

    // A rule wins over anything suggested before it was made, and takes its
    // suggestion along when it goes.
    const verdicts: RuleVerdict[] = [];
    const withoutRule = new Set<string>();
    for (const item of await engine.queue()) {
      if (item.state !== 'suggested') continue;
      const rule = await ruleFor(item);
      if (rule) {
        verdicts.push({
          transactionId: item.id,
          fingerprint: item.fingerprint,
          category: rule.category,
        });
      } else {
        withoutRule.add(item.id);
      }
    }
    let changed = await engine.withdraw(['rule'], withoutRule);

    const rows: { id: string; fingerprint: string; bankId: string }[] = [];
    let hasMore = false;
    const candidates = await engine.openForAi(
      askedWith,
      row =>
        bankTransactionId(row.importedId) !== null &&
        (!only || only.includes(row.id)),
      { isAskedAgain, offered: new Set(addable.values()) },
    );
    // Rows are asked about together only when the same categories were turned
    // down for them, which are then left out. The others come next.
    let dismissed: string[] | undefined;
    for (const item of candidates) {
      const bankId = bankTransactionId(item.importedId);
      if (
        bankId === null ||
        skippedByServer.has(skipKey(settings, item.fingerprint))
      ) {
        continue;
      }
      // What a rule decides stays the rule's, turned down or not, until the
      // person asks for something else.
      const rule = isAskedAgain
        ? await ruleFor(item)
        : await ownerRules.decide(item.id);
      if (rule) {
        verdicts.push({
          transactionId: item.id,
          fingerprint: item.fingerprint,
          category: rule.category,
        });
        continue;
      }
      // One whose category is gone changes nothing about the question.
      const turnedDown = categories
        .map(({ id }) => id)
        .filter(id => item.dismissed?.includes(id));
      dismissed ??= turnedDown;
      if (dismissed.join() !== turnedDown.join()) {
        hasMore = true;
        continue;
      }
      if (rows.length === AI_ROWS) {
        hasMore = true;
        break;
      }
      rows.push({ id: item.id, fingerprint: item.fingerprint, bankId });
    }
    changed += await engine.offerRules(verdicts);

    // The model answers with a name, so a name two categories share cannot
    // be told apart and is not offered.
    const byName = new Map<string, string | null>();
    for (const { id, name } of categories) {
      const key = name.trim();
      if (key && key.length <= 200) {
        byName.set(key, byName.has(key) ? null : id);
      }
    }
    const all = [...byName].filter((e): e is [string, string] => e[1] !== null);
    const offered = all.filter(([, id]) => !dismissed?.includes(id));
    // All turned down: the server takes no question without categories, and
    // the one that was dismissed is still not suggested.
    const names = new Map(offered.length > 0 ? offered : all);
    return { scope, changed, rows, hasMore, names, addable, askedWith };
  }

  /** Corrections are suggested a hundred at a time. */
  async function suggestCorrections(
    engine: Awaited<ReturnType<typeof open>>['engine'],
  ) {
    let made: number;
    do {
      const results = await engine.suggest({ limit: 100 });
      made = results.filter(r => r.state === 'suggested').length;
    } while (made >= 100);
  }

  /** What is uncategorized of these; a split transaction stands for its parts. */
  async function uncategorized(ids: readonly string[]) {
    const { engine, scope } = await open();
    const wanted = new Set(ids);
    const items = (await engine.queue()).filter(
      item =>
        wanted.has(item.id) ||
        (item.parentId !== null && wanted.has(item.parentId)),
    );
    return { ids: items.map(item => item.id), scope };
  }

  /**
   * Records what is about to be applied unseen, so that Review lists it with
   * why. Recorded first: a record of what was not applied lists nothing, but
   * nothing may be applied without one.
   */
  async function recordApplied(
    kind: AppliedKind,
    planned: readonly { id: string; suggestion: Suggestion }[],
  ) {
    if (planned.length === 0) return;
    await recordRun(uuidv4(), {
      at: new Date().toISOString(),
      kind,
      items: Object.fromEntries(
        planned.map(({ id, suggestion }) => [id, reasonFor(suggestion)]),
      ),
    });
  }

  /**
   * Records which of these arrivals one of the owner's rules categorized as
   * they came in (a saved category, or any rule that sets one).
   */
  async function recordSavedArrivals(arrived: readonly string[]) {
    const rows: { id: string; category: string }[] = [];
    for (let i = 0; i < arrived.length; i += 500) {
      const chunk = arrived.slice(i, i + 500);
      rows.push(
        ...(await db.all<{ id: string; category: string }>(
          `SELECT id, category FROM v_transactions_internal_alive
            WHERE category IS NOT NULL AND is_parent = 0
              AND transfer_id IS NULL
              AND id IN (${chunk.map(() => '?').join(',')})`,
          chunk,
        )),
      );
    }
    if (rows.length === 0) return;
    await ownerRules.refresh();
    const items: Record<string, AppliedReason> = {};
    for (const { id, category } of rows) {
      const rule = await ownerRules.decide(id);
      if (rule?.category === category) {
        items[id] = { category, source: 'rule' };
      }
    }
    if (Object.keys(items).length === 0) return;
    await runMutator(() =>
      recordRun(uuidv4(), {
        at: new Date().toISOString(),
        kind: 'saved',
        items,
      }),
    );
  }

  const service = {
    /**
     * Asks the AI about uncategorized bank transactions, if the person turned
     * it on, and keeps the answers as suggestions. The queue never waits for
     * this: only the two ends hold it, not the question in between. Any
     * trouble leaves the queue as it was. With `only`, no other transaction is
     * asked about.
     */
    async askAi(
      only?: readonly string[],
      trigger: AiAppReport['trigger'] = only ? 'chosen' : 'review',
    ): Promise<ReviewAiPass> {
      function none(
        stopped: AiFailure | null,
        changed = 0,
        waiting = 0,
      ): ReviewAiPass {
        reportAsked({ trigger, waiting, stopped: stopCode(stopped) });
        return { changed, hasMore: false, stopped };
      }
      const off = { reason: 'off', problem: null };
      if (!ai) return none(off);
      const settings = await ai.settings();
      // The server cannot be reached, or cannot have AI at all.
      if ('error' in settings) {
        return none({ reason: 'no-server', problem: settings.error });
      }
      if (!settings.data.enabled) {
        // Off takes along what a round like this one suggested. Turned on
        // again, the server still knows the answers.
        const changed = await serialize(async () =>
          (await open()).engine.withdraw(['ai', 'rule']),
        );
        return none(off, changed);
      }

      const {
        scope,
        changed: before,
        rows,
        hasMore,
        names,
        addable,
        askedWith,
      } = await serialize(() =>
        nextForAi(settings.data, only, trigger === 'chosen'),
      );
      if (rows.length === 0 || names.size === 0) return none(null, before);
      if (names.size > AI_CATEGORIES) {
        return none(
          { reason: 'not-allowed', problem: 'too-many-categories' },
          before,
          rows.length,
        );
      }
      const result = await ai.categories({
        transactions: rows.map(row => row.bankId),
        categories: [...names.keys()],
        addable: [...addable.keys()],
      });
      if ('error' in result) {
        return none(
          { reason: 'no-server', problem: result.error },
          before,
          rows.length,
        );
      }
      const { answers, stopped, provenance } = result.data;

      const made = await serialize(async () => {
        const { engine, scope: current } = await open();
        // Another budget or person since: these answers are not theirs.
        if (current !== scope) return 0;
        const toRecord: AiAnswer[] = [];
        for (const { id, fingerprint, bankId } of rows) {
          const answer = answers[bankId];
          if (!answer) continue;
          if (answer.kind === 'skipped') {
            skippedByServer.add(skipKey(settings.data, fingerprint));
            continue;
          }
          const category =
            answer.kind === 'answer' ? names.get(answer.value) : undefined;
          const key =
            answer.kind === 'answer' ? addable.get(answer.value) : undefined;
          toRecord.push({
            transactionId: id,
            fingerprint,
            answer:
              answer.kind === 'abstained'
                ? { kind: 'abstained' }
                : category && provenance
                  ? {
                      kind: 'category',
                      category,
                      model: provenance.model,
                      version: `${provenance.task}-v${provenance.version}`,
                    }
                  : key
                    ? { kind: 'new-category', key }
                    : { kind: 'invalid' },
          });
        }
        return engine.recordAi(toRecord, askedWith);
      });
      reportAsked({
        trigger,
        waiting: rows.length,
        by_rule: before,
        suggested: made,
        stopped: stopCode(stopped),
        round: result.data.round ?? null,
      });
      return {
        changed: before + made,
        // A round that answered nothing would only be the same one again.
        hasMore: hasMore && stopped === null && Object.keys(answers).length > 0,
        stopped,
      };
    },

    queue(): Promise<ReviewQueue> {
      return serialize(async () => {
        const { engine } = await open();
        // Finish any change an interruption left half done, then refresh
        // correction suggestions. No AI is asked here: askAi does that.
        await engine.recover();
        await engine.suggest({ limit: 100 });
        // One they have by now, however it came, is not offered any more.
        const addable = new Set(
          (await readAddableCategories()).map(({ key }) => key),
        );
        const items = (await engine.queue()).map(item =>
          item.newCategory && !addable.has(item.newCategory)
            ? { ...item, newCategory: undefined }
            : item,
        );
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

    /**
     * Categorizes each item, as one batch: explicit category or suggestion.
     * `seen`: the suggestions were on screen and accepted there, which makes
     * them the person's own choices.
     */
    approve(
      items: ReviewApproval[],
      { seen = false } = {},
    ): Promise<ReviewBatchResult> {
      return serialize(async () => {
        const opened = await open(items.map(item => item.id));
        const { engine, persistence } = opened;
        const ids = new Set(items.map(item => item.id));
        const before = recordJournal(persistence.state, ids);
        const batch = uuidv4();
        if (!seen) {
          // Suggestions accepted unseen (Categorize, Categorize all) are
          // listed for checking.
          const unseen = new Set(
            items.flatMap(item => ('category' in item ? [] : [item.id])),
          );
          if (unseen.size > 0) {
            await recordApplied(
              'categorize',
              (await engine.queue()).flatMap(({ id, state, suggestion }) =>
                unseen.has(id) && state === 'suggested' && suggestion
                  ? [{ id, suggestion }]
                  : [],
              ),
            );
          }
        }
        const result: ReviewBatchResult = {
          batch,
          applied: [],
          failed: [],
          saved: [],
        };
        for (const item of items) {
          try {
            if ('category' in item) {
              await engine.approve(item.id, item.category, { batch });
            } else {
              await engine.approve(item.id, undefined, {
                batch,
                shown: item.shown,
                seen,
              });
            }
            result.applied.push(item.id);
          } catch (error) {
            result.failed.push({ id: item.id, error: reviewErrorCode(error) });
          }
        }
        try {
          const { state } = persistence;
          const { rules, saved } = await saveCategories(state.decisions, batch);
          if (rules.length > 0) {
            state.savedRules = [...(state.savedRules ?? []), ...rules];
            await persistence.save();
          }
          result.saved = saved;
        } catch (error) {
          // The transactions are categorized all the same.
          logger.error('Could not save a category for a payee', error);
        }
        followAppUndo(
          opened,
          ids,
          before,
          recordJournal(persistence.state, ids),
        );
        return result;
      });
    },

    /**
     * Accepts whatever is suggested for these transactions now, unseen, as one
     * batch. Returns how many it categorized and how many had no suggestion.
     */
    applySuggestions(ids: string[]): Promise<{ count: number; left: number }> {
      return serialize(async () => {
        const opened = await open(ids);
        const { engine, persistence } = opened;
        await engine.recover();
        await suggestCorrections(engine);
        const wanted = new Set(ids);
        const before = recordJournal(persistence.state, wanted);
        const waiting = (await engine.queue()).filter(t => wanted.has(t.id));
        const batch = uuidv4();
        await recordApplied(
          'categorize',
          waiting.flatMap(({ id, state, suggestion }) =>
            state === 'suggested' && suggestion ? [{ id, suggestion }] : [],
          ),
        );
        let count = 0;
        for (const { id, state, suggestion } of waiting) {
          if (state !== 'suggested' || !suggestion) continue;
          await engine.approve(id, undefined, {
            batch,
            shown: suggestion.category,
          });
          count++;
        }
        const left = waiting.length - count;
        followAppUndo(
          opened,
          wanted,
          before,
          recordJournal(persistence.state, wanted),
        );
        ai?.report?.({
          step: 'applied',
          trigger: 'chosen',
          applied: count,
          left,
        });
        return { count, left };
      });
    },

    /**
     * Categorizes what bank sync just added, if the person turned that on:
     * asks the AI, then applies what is suggested. Only arrivals, and only
     * this once, so that what they undo stays undone on every device. Returns
     * how many it categorized. What is left waits in Review.
     */
    async categorizeArrivals(arrived: string[]): Promise<{ count: number }> {
      if (arrived.length === 0) return { count: 0 };
      // Saved categories apply as transactions arrive, whatever the setting.
      try {
        await recordSavedArrivals(arrived);
      } catch (error) {
        // The transactions keep their categories; only the list misses them.
        logger.error('Could not list what saved categories applied', error);
      }
      if (!(await isAutomaticOn())) return { count: 0 };
      const { ids, scope } = await serialize(() => uncategorized(arrived));
      if (ids.length === 0) return { count: 0 };
      let pass: ReviewAiPass;
      do {
        pass = await service.askAi(ids, 'arrivals');
      } while (pass.hasMore);
      if (pass.stopped?.reason === 'off') return { count: 0 };
      function reportArrivals(applied: number, failed: number) {
        ai?.report?.({
          step: 'applied',
          trigger: 'arrivals',
          applied,
          failed,
          left: ids.length - applied,
        });
      }

      // The mutation first, then the queue's turn, as in every handler here:
      // the other way round, two of them could wait for each other.
      return runMutator(() =>
        serialize(async () => {
          const { engine, scope: current } = await open(ids);
          // Another budget or person since, or turned off while it thought.
          if (current !== scope || !(await isAutomaticOn())) {
            return { count: 0 };
          }
          await suggestCorrections(engine);
          const wanted = new Set(ids);
          const planned = (await engine.queue()).flatMap(
            ({ id, state, suggestion }) =>
              wanted.has(id) && state === 'suggested' && suggestion
                ? [{ id, category: suggestion.category, suggestion }]
                : [],
          );
          if (planned.length === 0) {
            reportArrivals(0, 0);
            return { count: 0 };
          }
          const batch = uuidv4();
          await recordApplied('automatic', planned);
          let count = 0;
          for (const { id, category } of planned) {
            try {
              await engine.approve(id, undefined, { batch, shown: category });
              count++;
            } catch (error) {
              logger.error('Could not categorize a new transaction', error);
            }
          }
          reportArrivals(count, planned.length - count);
          return { count };
        }),
      );
    },

    /**
     * Gives a transaction categorized unseen the category the owner picked,
     * as their own choice: it counts toward the payee's saved category. Null
     * when its category is no longer the one applied (changed or undone
     * since), and then nothing changes.
     */
    async changeApplied(
      id: string,
      category: string,
    ): Promise<ReviewBatchResult | null> {
      const { undone } = await undoAutomatic({ ids: [id] });
      if (undone === 0) return null;
      return service.approve([{ id, category }]);
    },

    declineCategory(key: string) {
      return serialize(async () => (await open()).engine.declineCategory(key));
    },

    reject(items: ReviewShown[]) {
      return serialize(async () => {
        const opened = await open();
        const { engine, persistence } = opened;
        const ids = new Set(items.map(item => item.id));
        const before = recordJournal(persistence.state, ids);
        const failed: { id: string; error: ReviewErrorCode }[] = [];
        for (const { id, shown } of items) {
          try {
            await engine.reject(id, shown);
          } catch (error) {
            failed.push({ id, error: reviewErrorCode(error) });
          }
        }
        followAppUndo(
          opened,
          ids,
          before,
          recordJournal(persistence.state, ids),
        );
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
        const { state } = persistence;
        const rules = state.savedRules?.filter(r => r.batch === batch) ?? [];
        if (rules.length > 0) {
          await forgetCategories(rules);
          state.savedRules = state.savedRules?.filter(r => r.batch !== batch);
          await persistence.save();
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
        const opened = await open();
        const { engine, ledger, persistence } = opened;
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
        const ids = new Set([id, ...childIds]);
        const before = recordJournal(persistence.state, ids);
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
        const result: ReviewBatchResult = {
          batch,
          applied: [],
          failed: [],
          saved: [],
        };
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
        followAppUndo(
          opened,
          ids,
          before,
          recordJournal(persistence.state, ids),
        );
        return result;
      });
    },
  };
  return service;
}

export type ReviewService = ReturnType<typeof createReviewService>;

/** Why a suggestion was made, as Review shows it. */
function reasonFor(suggestion: Suggestion): AppliedReason {
  return {
    category: suggestion.category,
    // The CLI's local model is an AI too; it never applies in the app.
    source: suggestion.source === 'local-model' ? 'ai' : suggestion.source,
    ...(suggestion.model !== undefined && { model: suggestion.model }),
  };
}
