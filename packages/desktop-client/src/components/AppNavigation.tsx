import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as Platform from '@actual-app/core/shared/platform';
import { css } from '@emotion/css';

import { lastViewOf } from '#util/lastViews';

import { AppSearchButton } from './appSearch/AppSearchButton';
import { LinkCount } from './navigation/LinkCount';
import { MoreMenu } from './navigation/MoreMenu';
import { findCurrentLink } from './navigation/navigationModel';
import { navigationTabClassName } from './navigation/navigationTabStyle';
import { useFittingTabs } from './navigation/useFittingTabs';
import { useNavigationModel } from './navigation/useNavigationModel';
import { EditableBudgetName } from './sidebar/BudgetName';
import { Wordmark } from './Wordmark';

/** Height of the desktop top bar; the account panel opens just below it. */
export const APP_NAVIGATION_HEIGHT = 52;

export function AppNavigation() {
  const { isNarrowWidth } = useResponsive();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { desktopTabs, desktopMore } = useNavigationModel();
  const { rowRef, fittingCount } = useFittingTabs(desktopTabs.length);
  const moreLinks = [...desktopTabs.slice(fittingCount), ...desktopMore];
  const current = findCurrentLink([...desktopTabs, ...desktopMore], pathname);
  if (isNarrowWidth) return null;

  return (
    <View
      style={{
        flexShrink: 0,
        backgroundColor: theme.cardBackground,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: APP_NAVIGATION_HEIGHT,
          padding: '0 20px',
          gap: 28,
          WebkitAppRegion: 'drag',
          ...(!Platform.isBrowser && Platform.OS === 'mac'
            ? { paddingLeft: 86 }
            : {}),
        }}
      >
        <Wordmark />
        <nav
          data-testid="app-navigation"
          aria-label={t('Main navigation')}
          className={css({
            '--tab-gap': '24px',
            display: 'flex',
            gap: 'var(--tab-gap)',
            alignSelf: 'stretch',
            minWidth: 0,
            WebkitAppRegion: 'no-drag',
            '@media (max-width: 900px)': { '--tab-gap': '16px' },
          })}
        >
          <div
            ref={rowRef}
            className={css({
              display: 'flex',
              gap: 'var(--tab-gap)',
              minWidth: 0,
              overflow: 'hidden',
            })}
          >
            {desktopTabs.map(({ path, label }, index) => (
              <Link
                key={path}
                to={lastViewOf(path, path === current?.path)}
                aria-current={path === current?.path ? 'page' : undefined}
                className={navigationTabClassName}
                // A tab with no room is in the "…" menu instead.
                style={{
                  visibility: index < fittingCount ? undefined : 'hidden',
                }}
              >
                {label}
                <LinkCount path={path} />
              </Link>
            ))}
          </div>
          {moreLinks.length > 0 && (
            <MoreMenu
              links={moreLinks}
              current={moreLinks.find(link => link === current) ?? null}
            />
          )}
        </nav>
        <View style={{ marginLeft: 'auto', flexShrink: 0 }}>
          <AppSearchButton />
        </View>
        <View
          style={{
            maxWidth: 190,
            minWidth: 0,
            WebkitAppRegion: 'no-drag',
            '@media (max-width: 1100px)': { display: 'none' },
          }}
        >
          <EditableBudgetName />
        </View>
      </View>
    </View>
  );
}
