import * as fs from '#platform/server/fs';
import { createApp } from '#server/app';
import { getCurrentAccountUserId } from '#server/budgetfiles/ownership';
import { mutator } from '#server/mutators';
import * as prefs from '#server/prefs';

import { createReviewService } from './service';
import type { ReviewApproval, ReviewSplitLine } from './service';
import { reviewScope } from './storage';

export type {
  ReviewBatchResult,
  ReviewErrorCode,
  ReviewQueue,
  ReviewQueueItem,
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
});

function getQueue() {
  return service.queue();
}
function approve({ items }: { items: ReviewApproval[] }) {
  return service.approve(items);
}
function reject({ ids }: { ids: string[] }) {
  return service.reject(ids);
}
function undo({ batch }: { batch: string }) {
  return service.undo(batch);
}
function split({ id, lines }: { id: string; lines: ReviewSplitLine[] }) {
  return service.split(id, lines);
}

export type CategorizationHandlers = {
  'categorization-queue': typeof getQueue;
  'categorization-approve': typeof approve;
  'categorization-reject': typeof reject;
  'categorization-undo': typeof undo;
  'categorization-split': typeof split;
};

// Not `undoable`: these changes have their own journaled undo, which checks
// that nothing changed the transaction since.
export const app = createApp<CategorizationHandlers>();
app.method('categorization-queue', mutator(getQueue));
app.method('categorization-approve', mutator(approve));
app.method('categorization-reject', mutator(reject));
app.method('categorization-undo', mutator(undo));
app.method('categorization-split', mutator(split));
