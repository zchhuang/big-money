import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as Platform from '@actual-app/core/shared/platform';
import { css } from '@emotion/css';

import { useSidebarMenu } from '#hooks/useSidebarMenu';

import { EditableBudgetName } from './sidebar/BudgetName';
import { getSidebarMenuItemPath } from './sidebar/sidebarMenu';
import { useSidebarMenuItemDetails } from './sidebar/useSidebarMenuItemDetails';
import { Wordmark } from './Wordmark';

export function AppNavigation() {
  const { isNarrowWidth } = useResponsive();
  const { t } = useTranslation();
  const { sidebarItems } = useSidebarMenu();
  const itemDetails = useSidebarMenuItemDetails();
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
          minHeight: 52,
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
            display: 'flex',
            gap: 24,
            alignSelf: 'stretch',
            overflowX: 'auto',
            minWidth: 0,
            WebkitAppRegion: 'no-drag',
            '@media (max-width: 900px)': { gap: 16 },
          })}
        >
          {[
            ...sidebarItems.map(item => [
              getSidebarMenuItemPath(item.id, true),
              itemDetails[item.id].title,
            ]),
            ['/accounts', t('Accounts')],
            ['/settings', t('Settings')],
          ].map(([path, label]) => (
            <NavLink
              key={path}
              to={path}
              className={css({
                display: 'flex',
                alignItems: 'center',
                borderBottom: '2px solid transparent',
                color: theme.pageTextSubdued,
                textDecoration: 'none',
                whiteSpace: 'nowrap',
                '&[aria-current="page"]': {
                  borderBottomColor: theme.brand,
                  color: theme.pageText,
                  fontWeight: 600,
                },
                '&:hover': { color: theme.pageText },
              })}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <View
          style={{
            marginLeft: 'auto',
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
