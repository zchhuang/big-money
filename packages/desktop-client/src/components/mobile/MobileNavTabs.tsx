import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';

import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

export const MOBILE_NAV_HEIGHT = 60;

export function MobileNavTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const mainPaths = ['/budget', '/accounts', '/reports'];
  return (
    <nav
      aria-label={t('Main navigation')}
      className={css({
        display: 'flex',
        position: 'fixed',
        bottom: 0,
        width: '100%',
        minHeight: MOBILE_NAV_HEIGHT,
        paddingBottom: 'env(safe-area-inset-bottom)',
        zIndex: 100,
        backgroundColor: theme.mobileNavBackground,
        borderTop: `1px solid ${theme.tableBorder}`,
        '@media (min-width: 512px)': { display: 'none' },
      })}
    >
      {[
        ['/budget', t('Budget')],
        ['/accounts', t('Accounts')],
        ['/reports', t('Reports')],
        ['/more', t('More')],
      ].map(([path, label]) => {
        const selected =
          path === '/more'
            ? !mainPaths.some(value => pathname.startsWith(value))
            : pathname.startsWith(path);
        return (
          <NavLink
            key={path}
            to={path}
            aria-current={selected ? 'page' : undefined}
            className={css({
              display: 'flex',
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: MOBILE_NAV_HEIGHT,
              borderTop: `2px solid ${selected ? theme.brand : 'transparent'}`,
              color: selected ? theme.pageText : theme.pageTextSubdued,
              fontWeight: selected ? 600 : 400,
              textDecoration: 'none',
              fontSize: 14,
            })}
          >
            {label}
          </NavLink>
        );
      })}
    </nav>
  );
}
