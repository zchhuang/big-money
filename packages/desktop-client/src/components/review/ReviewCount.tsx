import { NavigationCount } from '#components/navigation/NavigationCount';

import { useReviewAttention } from './useReviewAttention';

/** Transactions waiting for review, beside Accounts in the navigation. */
export function ReviewCount() {
  return <NavigationCount {...useReviewAttention()} />;
}
