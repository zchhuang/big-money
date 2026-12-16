import { useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';

/**
 * Whether the page has the account list beside it: an account page on a
 * window with room. Elsewhere the accounts are in the account navigation.
 */
export function useHasAccountList(): boolean {
  const { pathname } = useLocation();
  const { isWideWidth } = useResponsive();
  return isWideWidth && /^\/accounts(\/|$)/.test(pathname);
}
