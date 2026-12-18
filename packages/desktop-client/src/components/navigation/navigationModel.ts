import type { TFunction } from 'i18next';

import { getSidebarMenuItemPath } from '#components/sidebar/sidebarMenu';
import type {
  SidebarMenuItem,
  SidebarMenuItemId,
} from '#components/sidebar/sidebarMenu';

export type NavigationLink = {
  path: string;
  label: string;
  /** Where the link goes, when not to `path` itself. */
  to?: string;
};

/** The alerts inbox (W10); the server's own routes are `/alerts`. */
export const ALERTS_PATH = getSidebarMenuItemPath('alerts', true);

/** Accounts, with the review lane beside its transactions. */
export const ACCOUNTS_PATH = getSidebarMenuItemPath('accounts', true);

/** Expected payments, on a wide screen and on a phone. */
export const SCHEDULES_PATH = getSidebarMenuItemPath('schedules', true);

export type NavigationModel = {
  /** The desktop top bar's tabs, in order. */
  desktopTabs: NavigationLink[];
  /** The "…" menu after the tabs: every other page. */
  desktopMore: NavigationLink[];
  /** The phone tab bar, in order. */
  phoneTabs: NavigationLink[];
  /** The phone More page: every page the tab bar does not reach. */
  phoneMore: NavigationLink[];
};

/** Pages that have their own phone tab, besides More. */
export const PHONE_TAB_PATHS = ['/wealth', '/budget', '/accounts'] as const;

/** The phone tab bar: fixed, so it needs no menu preferences. */
export function getPhoneTabs(t: TFunction): NavigationLink[] {
  return [
    { path: '/wealth', label: t('Wealth') },
    { path: '/budget', label: t('Budget') },
    // Opens on the transactions: what waits for review is a tab there.
    { path: '/accounts', label: t('Accounts'), to: '/accounts/all' },
    { path: '/more', label: t('More') },
  ];
}

/**
 * The link whose page is open. Payees is at `/settings/payees` when it is not
 * a tab, so the longest match wins over Settings.
 */
export function findCurrentLink(
  links: readonly NavigationLink[],
  pathname: string,
): NavigationLink | null {
  const matches = links.filter(
    ({ path }) => pathname === path || pathname.startsWith(`${path}/`),
  );
  return matches.reduce<NavigationLink | null>(
    (best, link) =>
      best && best.path.length >= link.path.length ? best : link,
    null,
  );
}

type NavigationModelInput = {
  /** The pages kept as tabs, in the person's order. */
  sidebarItems: SidebarMenuItem[];
  /** The pages that are not tabs, in the person's order. */
  moreItems: SidebarMenuItem[];
  titles: Record<SidebarMenuItemId, string>;
  t: TFunction;
};

/**
 * The one list of where the app's navigation goes, for the desktop top bar
 * and its "…" menu, the phone tab bar and the phone More page.
 */
export function getNavigationModel({
  sidebarItems,
  moreItems,
  titles,
  t,
}: NavigationModelInput): NavigationModel {
  const toLink = ({ id, hidden }: SidebarMenuItem): NavigationLink => ({
    path: getSidebarMenuItemPath(id, !hidden),
    label: titles[id],
  });
  const desktopTabs = sidebarItems.map(toLink);
  const desktopMore = moreItems.map(toLink);

  return {
    desktopTabs,
    desktopMore,
    phoneTabs: getPhoneTabs(t),
    phoneMore: [
      { path: '/transactions/new', label: t('Add transaction') },
      ...[...desktopTabs, ...desktopMore].filter(
        ({ path }) => !PHONE_TAB_PATHS.some(tabPath => tabPath === path),
      ),
      { path: '/notifications', label: t('Notifications') },
    ],
  };
}
