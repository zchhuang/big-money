import * as fs from '#platform/server/fs';
import { createApp } from '#server/app';
import { getCurrentAccountUserId } from '#server/budgetfiles/ownership';
import { askAiCategories, getAiSettings } from '#server/inference/app';
import { mutator } from '#server/mutators';
import * as prefs from '#server/prefs';
import { undoable } from '#server/undo';

import { createReviewService } from './service';
import type { ReviewApproval, ReviewShown, ReviewSplitLine } from './service';
import { applyStandardSet } from './standard-set';
import { reviewScope } from './storage';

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
  ai: { settings: getAiSettings, categories: askAiCategories },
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
function reject({ items }: { items: ReviewShown[] }) {
  return service.reject(items);
}
function undo({ batch }: { batch: string }) {
  return service.undo(batch);
}
function split({ id, lines }: { id: string; lines: ReviewSplitLine[] }) {
  return service.split(id, lines);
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
  'categorization-apply-standard-set': typeof applyStandardSet;
};

// Not `undoable`: these changes have their own journaled undo, which checks
// that nothing changed the transaction since.
export const app = createApp<CategorizationHandlers>();
app.method('categorization-queue', mutator(getQueue));
app.method('categorization-approve', mutator(approve));
app.method('categorization-reject', mutator(reject));
app.method('categorization-undo', mutator(undo));
app.method('categorization-split', mutator(split));
// Not a mutator: it changes no transaction, and a mutator would hold up every
// change in the app while a model thinks.
app.method('categorization-ask-ai', askAi);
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
