import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';

import { theme } from '@actual-app/components/theme';
import { tokens } from '@actual-app/components/tokens';
import { css } from '@emotion/css';

import { MoreCount } from '#components/navigation/MoreCount';
import {
  ACCOUNTS_PATH,
  PHONE_TAB_PATHS,
} from '#components/navigation/navigationModel';
import { useNavigationModel } from '#components/navigation/useNavigationModel';
import { ReviewCount } from '#components/review/ReviewCount';

export const MOBILE_NAV_HEIGHT = 60;

export function MobileNavTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { phoneTabs, phoneMore } = useNavigationModel();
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
        [`@media (min-width: ${tokens.breakpoint_small})`]: { display: 'none' },
      })}
    >
      {phoneTabs.map(({ path, label, to }) => {
        const selected =
          path === '/more'
            ? !PHONE_TAB_PATHS.some(value => pathname.startsWith(value))
            : pathname.startsWith(path);
        return (
          <Link
            key={path}
            to={to ?? path}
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
            {/* What needs attention on the More page shows from any tab. */}
            {path === '/more' && <MoreCount links={phoneMore} />}
            {path === ACCOUNTS_PATH && <ReviewCount />}
          </Link>
        );
      })}
    </nav>
  );
}
