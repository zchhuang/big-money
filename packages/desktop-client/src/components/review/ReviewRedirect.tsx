import { Navigate, useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { TO_REVIEW_PATH } from '#components/mobile/accounts/toReviewPath';

/**
 * Review was a page of its own until 2026-12-18; its links now open the
 * review lane beside the account's transactions, or To review on a phone.
 */
export function ReviewRedirect() {
  const location = useLocation();
  const { isNarrowWidth } = useResponsive();
  return (
    <Navigate
      to={isNarrowWidth ? TO_REVIEW_PATH : '/accounts'}
      state={{ ...location.state, openReview: true }}
      replace
    />
  );
}
