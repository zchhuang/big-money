import { useTranslation } from 'react-i18next';

import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';

import { describeError } from '#components/banksync/connectionStatus';

import { WealthAlert } from './WealthAlert';

/** What the server could not be asked, and what that leaves out. */
export function WealthFailures({
  sources,
  retry,
}: {
  sources: WealthSources;
  retry: () => void;
}) {
  const { t } = useTranslation();
  const { failures } = sources;
  if (failures.length === 0) return null;

  const says = failures.map(({ part }) => {
    switch (part) {
      case 'accounts':
        return sources.accounts === null
          ? t(
              'Your bank accounts could not be read, so the balance of every account a bank fills is unknown.',
            )
          : t(
              'Your bank accounts could not be read again, so they show as they were last read.',
            );
      case 'connections':
        return t(
          'Your connections could not be read, so a bank that needs you to sign in again may not show.',
        );
      default:
        return t(
          'Your holdings could not be read, so an account missing a price may not say so.',
        );
    }
  });
  const reasons = new Set(
    failures.map(({ reason }) => describeError(t, reason)),
  );
  return (
    <WealthAlert onRetry={retry}>{[...says, ...reasons].join(' ')}</WealthAlert>
  );
}
