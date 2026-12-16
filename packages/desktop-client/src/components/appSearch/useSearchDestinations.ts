import { useTranslation } from 'react-i18next';

import {
  SvgCog,
  SvgInboxCheck,
  SvgNotifications,
} from '@actual-app/components/icons/v1';
import { isElectron } from '@actual-app/core/shared/environment';

import { useServerURL } from '#components/ServerContext';
import { settingPath } from '#components/settings/settingsAnchors';
import type { SettingsAnchor } from '#components/settings/settingsAnchors';
import { getSidebarMenuItemPath } from '#components/sidebar/sidebarMenu';
import type { SidebarMenuItemId } from '#components/sidebar/sidebarMenu';
import { useSidebarMenuItemDetails } from '#components/sidebar/useSidebarMenuItemDetails';
import { useSidebarMenu } from '#hooks/useSidebarMenu';

type Icon = ReturnType<
  typeof useSidebarMenuItemDetails
>[SidebarMenuItemId]['Icon'];

export type SearchDestination = {
  id: string;
  name: string;
  keywords: string[];
  path: string;
  Icon: Icon;
};

type SearchDestinations = {
  /** The pages in the app's menus. */
  pages: SearchDestination[];
  /** Views inside a page: found by typing, not listed before that. */
  views: SearchDestination[];
  settings: SearchDestination[];
};

/** Everything app search can open by name, or by another word for it. */
export function useSearchDestinations(): SearchDestinations {
  const { t } = useTranslation();
  const { items } = useSidebarMenu();
  const details = useSidebarMenuItemDetails();
  const serverURL = useServerURL();

  // One string per entry, so a translator can give a different number of words.
  const words = (list: string) =>
    list
      .split(',')
      .map(word => word.trim())
      .filter(Boolean);

  const pageWords: Record<SidebarMenuItemId, string> = {
    wealth: t('net worth, home, total, overview, dashboard, balance'),
    budget: t(
      'spending, categories, monthly budget, budget over time, income, expenses',
    ),
    accounts: t(
      'transactions, register, all accounts, bank accounts, credit cards, cash, loans',
    ),
    portfolio: t(
      'investments, holdings, stocks, funds, shares, brokerage, retirement, allocation',
    ),
    review: t(
      'uncategorized, categorize, to review, review queue, suggestions, approve',
    ),
    reports: t('charts'),
    schedules: t(
      'recurring, bills, subscriptions, upcoming, expected payments, due, calendar',
    ),
    alerts: t('inbox, warnings, unusual, notify'),
    payees: t('merchants, vendors, stores, merge payees'),
    tags: t('labels, hashtags'),
    rules: t('automation, auto-categorize, rename payees'),
    connections: t(
      'Plaid, bank sync, link a bank, connect an account, institutions, refresh',
    ),
    settings: t('preferences, options, configuration'),
  };

  const pages = items.map(item => ({
    id: item.id,
    name: details[item.id].title,
    keywords: words(pageWords[item.id]),
    path: getSidebarMenuItemPath(item.id, !item.hidden),
    Icon: details[item.id].Icon,
  }));

  const views: SearchDestination[] = [
    {
      id: 'made-of',
      name: t("What it's made of"),
      keywords: words(
        t('assets, debts, liabilities, owe, own, net worth by account'),
      ),
      path: '/wealth/made-of',
      Icon: details.wealth.Icon,
    },
    {
      id: 'moved',
      name: t('What moved it'),
      keywords: words(t('net worth change, why net worth changed, gains')),
      path: '/wealth/moved',
      Icon: details.wealth.Icon,
    },
    {
      id: 'budget-table',
      name: t('Budget table'),
      keywords: words(
        t('to budget, budgeted, envelopes, category balances, month'),
      ),
      path: '/budget/table',
      Icon: details.budget.Icon,
    },
    {
      id: 'uncategorized',
      name: t('Uncategorized transactions'),
      keywords: words(t('no category, missing category')),
      path: '/categories/uncategorized',
      Icon: SvgInboxCheck,
    },
    {
      id: 'notifications',
      name: t('Notifications'),
      keywords: words(t('news, messages')),
      path: '/notifications',
      Icon: SvgNotifications,
    },
  ];

  const setting = (
    anchor: SettingsAnchor,
    name: string,
    keywords: string,
  ): SearchDestination => ({
    id: anchor,
    name,
    keywords: words(keywords),
    path: settingPath(anchor),
    Icon: SvgCog,
  });

  const settings = [
    setting(
      'themes',
      t('Themes'),
      t('late mode, dark mode, night mode, colors, appearance'),
    ),
    setting(
      'navigation',
      t('Navigation'),
      t('start page, home page, tabs, menu, hide a page'),
    ),
    setting(
      'formatting',
      t('Formatting'),
      t('number format, date format, decimals, first day of the week'),
    ),
    setting('language', t('Language'), t('translation, locale')),
    setting(
      'budget-type',
      t('Budget type'),
      t('envelope budget, tracking budget'),
    ),
    ...(serverURL
      ? [
          setting(
            'phone-notifications',
            t('Phone notifications'),
            t('push notifications, quiet hours, lock screen, phones'),
          ),
          setting(
            'ai-suggestions',
            t('AI suggestions'),
            t('model, Gemini API key, Ollama, Vertex, daily limit'),
          ),
          setting(
            'authentication',
            t('Authentication method'),
            t('password, sign in, log in, OpenID, security'),
          ),
          setting(
            'encryption',
            t('End-to-end encryption'),
            t('encryption key, encryption password, security'),
          ),
          setting(
            'server-backups',
            t('Server backups'),
            t('backup key, back up, restore'),
          ),
        ]
      : []),
    ...(isElectron()
      ? [setting('backups', t('Backups'), t('back up, restore'))]
      : []),
    setting('export', t('Export'), t('download, zip, export data')),
    setting(
      'about',
      t('About'),
      t('version, updates, release notes, changelog'),
    ),
    setting('budget-file', t('Budget file'), t('budget ID, sync ID')),
    setting(
      'budget-cache',
      t('Budget cache'),
      t('reset cache, troubleshooting, wrong numbers'),
    ),
    setting('reset-sync', t('Sync'), t('reset sync, troubleshooting')),
    setting(
      'repair-transactions',
      t('Split transactions and transfers'),
      t('repair transactions, fix splits, troubleshooting'),
    ),
    setting(
      'experimental',
      t('Experimental features'),
      t('feature flags, beta, labs'),
    ),
  ];

  return { pages, views, settings };
}
