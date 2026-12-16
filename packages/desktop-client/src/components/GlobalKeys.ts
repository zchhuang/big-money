import { useEffect } from 'react';
import { useLocation } from 'react-router';

import * as Platform from '@actual-app/core/shared/platform';

import { findCurrentLink } from '#components/navigation/navigationModel';
import { useNavigationModel } from '#components/navigation/useNavigationModel';
import { useNavigate } from '#hooks/useNavigate';
import { lastViewOf } from '#util/lastViews';

/** Cmd+1 to Cmd+5 open the top bar's first five tabs, in their order. */
export const TAB_KEY_COUNT = 5;

export function GlobalKeys() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { desktopTabs } = useNavigationModel();
  useEffect(() => {
    const handleKeys = (e: KeyboardEvent) => {
      if (Platform.isBrowser) {
        return;
      }

      if (e.metaKey) {
        const tab = desktopTabs.slice(0, TAB_KEY_COUNT)[Number(e.key) - 1];
        if (tab) {
          e.preventDefault();
          const isCurrent =
            findCurrentLink(desktopTabs, pathname)?.path === tab.path;
          void navigate(lastViewOf(tab.path, isCurrent));
          return;
        }
        switch (e.key) {
          case ',':
            if (Platform.OS === 'mac') {
              void navigate('/settings');
            }
            break;
          default:
        }
      }
    };

    document.addEventListener('keydown', handleKeys);

    return () => document.removeEventListener('keydown', handleKeys);
  }, [navigate, pathname, desktopTabs]);

  return null;
}
