import type { ReactNode } from 'react';

import { PrivacyFilter } from '#components/PrivacyFilter';

/** What privacy mode hides on the portfolio pages, on a phone too. */
export function Private({ children }: { children: ReactNode }) {
  return (
    <PrivacyFilter isOnPhones style={{ display: 'inline-flex' }}>
      {children}
    </PrivacyFilter>
  );
}
