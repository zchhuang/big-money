import { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { FeatureErrorFallback } from '#components/FeatureErrorFallback';
import { AddScheduleButton } from '#components/mobile/schedules/AddScheduleButton';
import { MobilePageHeader, Page } from '#components/Page';

import { ExpectedPayments } from './ExpectedPayments';

export function Schedules() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [attempt, setAttempt] = useState(0);
  const content = (
    <ErrorBoundary FallbackComponent={FeatureErrorFallback}>
      <ExpectedPayments key={attempt} onRetry={() => setAttempt(attempt + 1)} />
    </ErrorBoundary>
  );

  // On a wide screen the route brings the page and its title.
  return isNarrowWidth ? (
    <Page
      header={
        <MobilePageHeader
          title={t('Expected payments')}
          rightContent={<AddScheduleButton />}
        />
      }
      padding={0}
    >
      {content}
    </Page>
  ) : (
    content
  );
}
