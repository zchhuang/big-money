import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as Platform from '@actual-app/core/shared/platform';
import { css } from '@emotion/css';

import { UnreadCount } from './alerts/UnreadCount';
import { ALERTS_PATH, SCHEDULES_PATH } from './navigation/navigationModel';
import { useNavigationModel } from './navigation/useNavigationModel';
import { SuggestionCount } from './schedules/SuggestionCount';
import { EditableBudgetName } from './sidebar/BudgetName';
import { Wordmark } from './Wordmark';

/** Height of the desktop top bar; the account panel opens just below it. */
export const APP_NAVIGATION_HEIGHT = 52;

export function AppNavigation() {
  const { isNarrowWidth } = useResponsive();
  const { t } = useTranslation();
  const { desktop } = useNavigationModel();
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
            display: 'flex',
            gap: 24,
            alignSelf: 'stretch',
            overflowX: 'auto',
            minWidth: 0,
            WebkitAppRegion: 'no-drag',
            '@media (max-width: 900px)': { gap: 16 },
          })}
        >
          {desktop.map(({ path, label }) => (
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
              {path === ALERTS_PATH && <UnreadCount />}
              {path === SCHEDULES_PATH && <SuggestionCount />}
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
