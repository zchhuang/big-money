import type { TFunction } from 'i18next';

import { getSidebarMenuItemPath } from '#components/sidebar/sidebarMenu';
import type {
  SidebarMenuItem,
  SidebarMenuItemId,
} from '#components/sidebar/sidebarMenu';

export type NavigationLink = { path: string; label: string };

/** The alerts inbox (W10); the server's own routes are `/alerts`. */
export const ALERTS_PATH = '/inbox';

/** Schedules, when it is in the menu; also its phone page. */
export const SCHEDULES_PATH = '/schedules';

/** The portfolio overview (W5.1). */
export const PORTFOLIO_PATH = '/portfolio';

export type NavigationModel = {
  /** The desktop top bar, in order. */
  desktop: NavigationLink[];
  /** The phone tab bar, in order. */
  phoneTabs: NavigationLink[];
  /** The phone More page: every page the tab bar does not reach. */
  phoneMore: NavigationLink[];
};

/** Pages that have their own phone tab, besides More. */
export const PHONE_TAB_PATHS = ['/wealth', '/budget', '/review'] as const;

/** The phone tab bar: fixed, so it needs no menu preferences. */
export function getPhoneTabs(t: TFunction): NavigationLink[] {
  return [
    { path: '/wealth', label: t('Wealth') },
    { path: '/budget', label: t('Budget') },
    { path: '/review', label: t('Review') },
    { path: '/more', label: t('More') },
  ];
}

type NavigationModelInput = {
  /** Menu items the user can reach, in their chosen order. */
  availableItems: SidebarMenuItem[];
  /** The available items the user keeps in the menu. */
  sidebarItems: SidebarMenuItem[];
  titles: Record<SidebarMenuItemId, string>;
  t: TFunction;
};

/**
 * The one list of where the app's navigation goes, for the desktop top bar,
 * the phone tab bar and the phone More page.
 */
export function getNavigationModel({
  availableItems,
  sidebarItems,
  titles,
  t,
}: NavigationModelInput): NavigationModel {
  const isInMenu = (id: SidebarMenuItemId) =>
    sidebarItems.some(item => item.id === id);
  const link = (id: SidebarMenuItemId): NavigationLink => ({
    path: getSidebarMenuItemPath(id, isInMenu(id)),
    label: titles[id],
  });

  const settings = { path: '/settings', label: t('Settings') };
  const alerts = { path: ALERTS_PATH, label: t('Alerts') };
  const accounts = { path: '/accounts', label: t('Accounts') };
  const portfolio = { path: PORTFOLIO_PATH, label: t('Portfolio') };
  const phoneTabs = getPhoneTabs(t);

  return {
    desktop: [
      ...sidebarItems.map(item => link(item.id)),
      accounts,
      portfolio,
      alerts,
      settings,
    ],
    phoneTabs,
    phoneMore: [
      accounts,
      { path: '/transactions/new', label: t('Add transaction') },
      ...availableItems
        .map(item => link(item.id))
        .filter(
          item => !(PHONE_TAB_PATHS as readonly string[]).includes(item.path),
        ),
      portfolio,
      alerts,
      settings,
      { path: '/notifications', label: t('Notifications') },
    ],
  };
}
