import { useEffect } from 'react';
import type { CSSProperties } from 'react';
import { NavLink, useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

import { rememberView } from '#util/lastViews';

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

type ViewTabsProps = {
  /** Names the set, for assistive technology. */
  label: string;
  tabs: ReadonlyArray<{ to: string; label: string }>;
  style?: CSSProperties;
};

/** The views of one page, each at its own address. */
export function ViewTabs({ label, tabs, style }: ViewTabsProps) {
  const { isNarrowWidth } = useResponsive();
  const { pathname } = useLocation();
  // The first tab is the page's own address, where links to it point.
  const page = tabs[0].to;
  useEffect(() => rememberView(page, pathname), [page, pathname]);
  return (
    <nav
      aria-label={label}
      style={{
        display: 'flex',
        flexShrink: 0,
        // Three labels fit on a phone; longer ones scroll sideways.
        gap: isNarrowWidth ? 16 : 22,
        overflowX: 'auto',
        whiteSpace: 'nowrap',
        fontSize: isNarrowWidth ? 15 : 14,
        borderBottom: `1px solid ${theme.tableBorder}`,
        ...style,
      }}
    >
      {tabs.map(tab => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end
          className={tabClass}
          style={{ minHeight: isNarrowWidth ? 44 : undefined }}
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
