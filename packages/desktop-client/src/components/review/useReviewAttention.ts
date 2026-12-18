import { useTranslation } from 'react-i18next';

import { useReviewSummary } from '#hooks/useReviewSummary';

/** What the navigation says of Accounts: transactions waiting for review. */
export function useReviewAttention() {
  const { t } = useTranslation();
  const counts = useReviewSummary()?.countByAccount ?? {};
  const count = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return {
    count,
    label:
      count === 1
        ? t(', 1 transaction to review')
        : t(', {{count}} transactions to review', { count }),
  };
}
