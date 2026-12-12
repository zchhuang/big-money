// The review contract is shared with the app through loot-core.
import type { ReviewPersistence as SharedReviewPersistence } from '@actual-app/core/shared/categorization/types';

export type {
  Decision,
  LocalModel,
  ReviewCategory,
  ReviewEntry,
  ReviewLedger,
  ReviewState,
  ReviewTransaction,
  Suggestion,
} from '@actual-app/core/shared/categorization/types';

export type ReviewPersistence = Omit<SharedReviewPersistence, 'save'> & {
  // The CLI writes synchronously under its budget lock.
  save(): void;
  // Set when feedback from before it was kept per person was found on this
  // open: this person just claimed it, or someone else on the device had.
  earlierFeedback?: 'claimed' | 'claimed-by-another';
};
