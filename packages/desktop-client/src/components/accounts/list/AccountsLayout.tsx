import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { PhoneAccountsLayout } from '#components/mobile/accounts/PhoneAccountsLayout';

import { DesktopAccountsLayout } from './DesktopAccountsLayout';

/** Around the account pages, so what they share is read once. */
export function AccountsLayout() {
  const { isNarrowWidth } = useResponsive();
  return isNarrowWidth ? <PhoneAccountsLayout /> : <DesktopAccountsLayout />;
}
