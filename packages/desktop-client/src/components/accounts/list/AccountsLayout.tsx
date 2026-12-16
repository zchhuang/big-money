import { Outlet } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { DesktopAccountsLayout } from './DesktopAccountsLayout';

/** Around the account pages, so the list stays put from one to the next. */
export function AccountsLayout() {
  const { isNarrowWidth } = useResponsive();
  return isNarrowWidth ? <Outlet /> : <DesktopAccountsLayout />;
}
