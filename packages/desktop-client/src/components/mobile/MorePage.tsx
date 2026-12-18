import { Trans, useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgSearchAlternate } from '@actual-app/components/icons/v2';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';

import { useAppSearch } from '#components/appSearch/AppSearchProvider';
import { LinkCount } from '#components/navigation/LinkCount';
import { useNavigationModel } from '#components/navigation/useNavigationModel';
import { MobilePageHeader, Page } from '#components/Page';
import { EditableBudgetName } from '#components/sidebar/BudgetName';
import { Wordmark } from '#components/Wordmark';

export function MorePage() {
  const { t } = useTranslation();
  const { phoneMore } = useNavigationModel();
  const { openSearch } = useAppSearch();
  const { isNarrowWidth } = useResponsive();
  return (
    <Page
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('More')} privacyToggle />
        ) : (
          t('More')
        )
      }
    >
      <View style={{ padding: 20, paddingBottom: 80, gap: 24 }}>
        <Wordmark />
        <EditableBudgetName />
        <Button
          onPress={() => openSearch()}
          style={{ height: 44, justifyContent: 'flex-start', gap: 8 }}
        >
          <SvgSearchAlternate width={14} height={14} />
          <Trans>Search the app</Trans>
        </Button>
        <nav
          aria-label={t('More pages')}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            borderTop: `1px solid ${theme.tableBorder}`,
          })}
        >
          {phoneMore.map(({ path, label }) => (
            <NavLink
              key={path}
              to={path}
              className={css({
                minHeight: 52,
                padding: '16px 0',
                color: theme.pageText,
                borderBottom: `1px solid ${theme.tableBorder}`,
                textDecoration: 'none',
              })}
            >
              {label}
              <LinkCount path={path} />
            </NavLink>
          ))}
        </nav>
      </View>
    </Page>
  );
}
