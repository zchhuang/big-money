import * as connection from '#platform/server/connection';
import * as fs from '#platform/server/fs';
import { createApp } from '#server/app';
import { getCurrentAccountUserId } from '#server/budgetfiles/ownership';
import {
  askAiCategories,
  getAiSettings,
  reportAi,
} from '#server/inference/app';
import { mutator } from '#server/mutators';
import * as prefs from '#server/prefs';
import { undoable } from '#server/undo';

import { confirmAutomatic, listAutomatic, undoAutomatic } from './automatic';
import { createReviewService } from './service';
import type { ReviewApproval, ReviewShown, ReviewSplitLine } from './service';
import {
  addNamedStandardCategory,
  addStandardCategory,
  applyStandardSet,
} from './standard-set';
import { reviewScope } from './storage';

export type {
  AppliedKind,
  AppliedSource,
  AutomaticBatch,
  AutomaticItem,
} from './automatic';
export type {
  ReviewAiPass,
  ReviewApproval,
  ReviewBatchResult,
  ReviewErrorCode,
  ReviewQueue,
  ReviewQueueItem,
  ReviewShown,
  ReviewSplitLine,
} from './service';

const service = createReviewService({
  async location() {
    const budgetId = prefs.getPrefs()?.id;
    if (!budgetId) throw new Error('No budget is open');
    return {
      budgetDir: fs.getBudgetDir(budgetId),
      scope: reviewScope(budgetId, await getCurrentAccountUserId()),
    };
  },
  ai: {
    settings: getAiSettings,
    categories: askAiCategories,
    report: reportAi,
  },
});

function getQueue() {
  return service.queue();
}
function approve({
  items,
  seen,
}: {
  items: ReviewApproval[];
  /** The suggestions were on screen, and accepted there. */
  seen?: boolean;
}) {
  return service.approve(items, { seen });
}
function applySuggestions({ ids }: { ids: string[] }) {
  return service.applySuggestions(ids);
}
async function categorizeArrivals({ ids }: { ids: string[] }) {
  const result = await service.categorizeArrivals(ids);
  // Open transaction lists read again on this, as after a bank sync.
  if (result.count > 0) {
    connection.send('sync-event', {
      type: 'success',
      tables: ['transactions'],
    });
  }
  return result;
}
function getAutomatic() {
  return listAutomatic();
}
function changeAutomatic({ id, category }: { id: string; category: string }) {
  return service.changeApplied(id, category);
}
function reject({ items }: { items: ReviewShown[] }) {
  return service.reject(items);
}
function undo({ batch }: { batch: string }) {
  return service.undo(batch);
}
function split({ id, lines }: { id: string; lines: ReviewSplitLine[] }) {
  return service.split(id, lines);
}

async function addCategory({ key, name }: { key: string; name?: string }) {
  if (name === undefined) return addStandardCategory(key);
  const added = await addNamedStandardCategory(key, name);
  // Under another name it would look missing, and be suggested again.
  if ('id' in added) await service.declineCategory(key);
  return added;
}
function declineCategory({ key }: { key: string }) {
  return service.declineCategory(key);
}

function askAi({ only }: { only?: string[] } = {}) {
  return service.askAi(only);
}

export type CategorizationHandlers = {
  'categorization-queue': typeof getQueue;
  'categorization-approve': typeof approve;
  'categorization-apply-suggestions': typeof applySuggestions;
  'categorization-reject': typeof reject;
  'categorization-undo': typeof undo;
  'categorization-split': typeof split;
  'categorization-ask-ai': typeof askAi;
  'categorization-arrivals': typeof categorizeArrivals;
  'categorization-automatic': typeof getAutomatic;
  'categorization-automatic-undo': typeof undoAutomatic;
  'categorization-automatic-confirm': typeof confirmAutomatic;
  'categorization-automatic-change': typeof changeAutomatic;
  'categorization-apply-standard-set': typeof applyStandardSet;
  'categorization-add-category': typeof addCategory;
  'categorization-decline-category': typeof declineCategory;
};

export const app = createApp<CategorizationHandlers>();
app.method('categorization-queue', mutator(getQueue));
// Choices, dismissals and splits are on the app's undo and redo, like any
// other change to a transaction (owner's decision, 2026-12-18). The journal
// in the budget folder follows them (journal-undo.ts).
app.method('categorization-approve', mutator(undoable(approve)));
app.method('categorization-reject', mutator(undoable(reject)));
// The CLI's and older clients' own undo of a batch; the app no longer offers it.
app.method('categorization-undo', mutator(undo));
app.method('categorization-split', mutator(undoable(split)));
app.method('categorization-decline-category', declineCategory);
// Not a mutator: it changes no transaction, and a mutator would hold up every
// change in the app while a model thinks.
app.method('categorization-ask-ai', askAi);
// Nor is this one, for the same reason: it writes in a mutation of its own.
// That is not undoable, as nobody pressed anything: Cmd/Ctrl+Z must take back
// what the person did last, and Review undoes this.
app.method('categorization-arrivals', categorizeArrivals);
app.method('categorization-automatic', getAutomatic);
app.method('categorization-automatic-undo', mutator(undoable(undoAutomatic)));
// Looks right only takes rows off a list: the app's undo can put them back.
app.method(
  'categorization-automatic-confirm',
  mutator(undoable(confirmAutomatic)),
);
// Change takes the applied category off and makes a choice: one step to undo.
app.method(
  'categorization-automatic-change',
  mutator(undoable(changeAutomatic)),
);
// For pages whose Undo is the app's own, such as an account: Review's reaches
// only what Review did.
app.method(
  'categorization-apply-suggestions',
  mutator(undoable(applySuggestions)),
);
// Unlike the rest, a change to the budget's categories: the app's undo.
app.method(
  'categorization-apply-standard-set',
  mutator(undoable(applyStandardSet)),
);
app.method('categorization-add-category', mutator(undoable(addCategory)));
