import { useEffect, useEffectEvent } from 'react';

import { useNavigate } from '#hooks/useNavigate';

import { parseAppLink } from './appLinks';
import { useAppSearch } from './AppSearchProvider';
import { useSearchDestinations } from './useSearchDestinations';

/**
 * Follows `bigmoney://` links in the desktop app. The main process keeps the
 * last link until it is taken, so one that starts the app waits for a budget.
 */
export function AppLinkListener() {
  const navigate = useNavigate();
  const { openSearch, closeSearch } = useAppSearch();
  const { pages } = useSearchDestinations();

  const follow = useEffectEvent(async () => {
    const link = await window.Actual.takeAppLink();
    const target = link && parseAppLink(link, pages);
    if (!target) return;
    if (target.kind === 'search') {
      openSearch(target.text);
    } else {
      closeSearch();
      void navigate(target.path);
    }
  });

  useEffect(() => {
    void follow();
    return window.Actual.onAppLink(() => void follow());
  }, []);

  return null;
}
