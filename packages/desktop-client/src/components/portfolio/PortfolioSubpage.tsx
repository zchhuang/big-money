import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page, PageHeader } from '#components/Page';
import { useNavigate } from '#hooks/useNavigate';

import { PortfolioLink } from './PortfolioLink';

/** A page under the portfolio, with the way back up to it. */
export function PortfolioSubpage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  return (
    <Page
      width="columns"
      header={
        isNarrowWidth ? (
          <MobilePageHeader
            title={title}
            privacyToggle
            leftContent={
              <MobileBackButton onPress={() => void navigate('/portfolio')} />
            }
          />
        ) : (
          <View>
            <nav
              aria-label={t('Up')}
              style={{
                marginLeft: 20,
                fontSize: 12,
                color: theme.pageTextSubdued,
              }}
            >
              <PortfolioLink to="/portfolio">
                <Trans>Portfolio</Trans>
              </PortfolioLink>
            </nav>
            <PageHeader title={title} />
          </View>
        )
      }
    >
      <View
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 16,
          paddingBottom: MOBILE_NAV_HEIGHT,
        }}
      >
        {children}
      </View>
    </Page>
  );
}
