import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

const tabClass = css({
  display: 'flex',
  alignItems: 'center',
  padding: '6px 0',
  color: theme.pageTextSubdued,
  textDecoration: 'none',
  '&:hover': { color: theme.pageText },
  '&[aria-current="page"]': {
    color: theme.pageText,
    fontWeight: 600,
    boxShadow: `inset 0 -2px 0 ${theme.brand}`,
  },
});

/** The views of Wealth. The balance sheet is home. */
export function WealthTabs() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  return (
    <nav
      aria-label={t('Wealth views')}
      style={{
        display: 'flex',
        gap: 22,
        fontSize: isNarrowWidth ? 15 : 14,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      {[
        { to: '/wealth', label: t('Balance sheet') },
        { to: '/wealth/made-of', label: t("What it's made of") },
      ].map(({ to, label }) => (
        <NavLink
          key={to}
          to={to}
          end
          className={tabClass}
          style={{ minHeight: isNarrowWidth ? 44 : undefined }}
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
