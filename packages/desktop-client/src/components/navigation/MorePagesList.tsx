import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

import { LinkCount } from './LinkCount';
import type { NavigationLink } from './navigationModel';

type MorePagesListProps = {
  links: readonly NavigationLink[];
  current: NavigationLink | null;
  onFollow: () => void;
};

/**
 * The links in the open "…" menu. Tab reaches every one; the arrows, Home and
 * End move too, as in the app's other menus.
 */
export function MorePagesList({
  links,
  current,
  onFollow,
}: MorePagesListProps) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLElement>(null);

  // Opening it puts the keyboard on the open page, else on the first one.
  useEffect(() => {
    const list = listRef.current;
    (
      list?.querySelector<HTMLElement>('[aria-current]') ??
      list?.querySelector('a')
    )?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const items = [...event.currentTarget.querySelectorAll('a')];
    const index = items.findIndex(item => item === document.activeElement);
    const targets: Record<string, number> = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (Math.max(index, 0) - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    if (!(event.key in targets)) return;
    event.preventDefault();
    items[targets[event.key]].focus();
  }

  return (
    <nav ref={listRef} aria-label={t('More pages')} onKeyDown={onKeyDown}>
      {links.map(({ path, label }) => (
        <Link
          key={path}
          to={path}
          aria-current={path === current?.path ? 'page' : undefined}
          onClick={onFollow}
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 36,
            padding: '0 14px',
            color: theme.menuItemText,
            textDecoration: 'none',
            '&[aria-current="page"]': { fontWeight: 600 },
            '&:hover, &:focus-visible': {
              backgroundColor: theme.menuItemBackgroundHover,
              color: theme.menuItemTextHover,
              outline: 'none',
            },
          })}
        >
          {label}
          <LinkCount path={path} />
        </Link>
      ))}
    </nav>
  );
}
