import {
  isSettingsAnchor,
  settingPath,
} from '#components/settings/settingsAnchors';

import type { SearchDestination } from './useSearchDestinations';

export type AppLinkTarget =
  | { kind: 'page'; path: string }
  | { kind: 'search'; text: string };

const SETTINGS_PAGES = ['general', 'categories', 'advanced', 'experimental'];
const MAX_SEARCH_LENGTH = 200;

/**
 * What a `bigmoney://` link opens. Any program or web page can call one, so a
 * link only ever shows a page or fills in the search, and anything not named
 * here is ignored. docs/big-money/APP_LINKS.md lists them.
 */
export function parseAppLink(
  link: string,
  pages: readonly Pick<SearchDestination, 'id' | 'path'>[],
): AppLinkTarget | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'bigmoney:') return null;

  const [page, part, ...rest] = `${url.hostname}${url.pathname}`
    .toLowerCase()
    .split('/')
    .filter(Boolean);
  if (rest.length > 0) return null;

  if (page === 'search' && !part) {
    const text = url.searchParams.get('q') ?? '';
    return { kind: 'search', text: text.slice(0, MAX_SEARCH_LENGTH) };
  }
  if (page === 'settings' && part) {
    if (isSettingsAnchor(part)) {
      return { kind: 'page', path: settingPath(part) };
    }
    return SETTINGS_PAGES.includes(part)
      ? { kind: 'page', path: `/settings/${part}` }
      : null;
  }
  // Account IDs are UUIDs.
  if (page === 'accounts' && part) {
    return /^[0-9a-f-]{36}$/.test(part)
      ? { kind: 'page', path: `/accounts/${part}` }
      : null;
  }
  const path = !part && pages.find(({ id }) => id === page)?.path;
  return path ? { kind: 'page', path } : null;
}
