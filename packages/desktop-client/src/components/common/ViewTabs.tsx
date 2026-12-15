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

type ViewTabsProps = {
  /** Names the set, for assistive technology. */
  label: string;
  tabs: ReadonlyArray<{ to: string; label: string }>;
};

/** The views of one page, each at its own address. */
export function ViewTabs({ label, tabs }: ViewTabsProps) {
  const { isNarrowWidth } = useResponsive();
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
