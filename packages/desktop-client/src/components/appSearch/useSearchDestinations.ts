import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCog,
  SvgInboxCheck,
  SvgNotifications,
  SvgViewList,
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
  const { isNarrowWidth } = useResponsive();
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
      'transactions, register, all accounts, bank accounts, credit cards, cash, loans, review, needs you, uncategorized, categorize, to review, suggestions, approve',
    ),
    portfolio: t(
      'investments, holdings, stocks, funds, shares, brokerage, retirement, allocation, ticker, quote, look up a stock, ETF',
    ),
    reports: t('charts'),
    schedules: t(
      'recurring, bills, subscriptions, upcoming, expected payments, due, calendar',
    ),
    owed: t(
      'needs repayment, owes me, IOU, pay back, repaid, Venmo, lent, split the bill',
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

  const payeesPath = pages.find(page => page.id === 'payees')?.path;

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
      id: 'equity',
      name: t('Equity'),
      keywords: words(
        t(
          'carta, stock options, rsu, shares, grants, vesting, private company, startup equity',
        ),
      ),
      path: '/accounts/equity',
      Icon: details.accounts.Icon,
    },
    {
      id: 'watchlists',
      name: t('Watchlists'),
      keywords: words(
        t(
          'watchlist, watch, follow, track a stock, target price, ideas, thesis, tickers',
        ),
      ),
      path: '/portfolio/watchlists',
      Icon: details.portfolio.Icon,
    },
    {
      id: 'trade-orders',
      name: t('Orders'),
      keywords: words(
        t(
          'orders, trade log, trades, buy, sell, limit order, stop, fidelity, rationale',
        ),
      ),
      path: '/portfolio/orders',
      Icon: details.portfolio.Icon,
    },
    {
      id: 'budget-table',
      name: t('Budget table'),
      keywords: words(
        t(
          'to budget, budgeted, by category, year, history, over budget, usual, trend, rising, unused',
        ),
      ),
      path: '/budget/table',
      Icon: details.budget.Icon,
    },
    {
      id: 'budget-check',
      name: t('Budget check'),
      keywords: words(
        t(
          'insights, over budget, rising, unused, lumpy, suggested budget, realistic',
        ),
      ),
      path: '/budget/check',
      Icon: details.budget.Icon,
    },
    {
      id: 'budget-classic',
      name: t('Classic budget table'),
      keywords: words(
        t('envelopes, category balances, notes, goals, templates, month'),
      ),
      path: '/budget/classic',
      Icon: details.budget.Icon,
    },
    {
      id: 'suggested-budget',
      name: t('Suggested budget'),
      keywords: words(
        t('budget from spending, generate a budget, baseline, starter budget'),
      ),
      path: '/budget/suggest',
      Icon: details.budget.Icon,
    },
    {
      id: 'budget-setup',
      name: t('Set up budget'),
      keywords: words(
        t(
          'set up from your spending, onboarding, one-offs, yearly costs, sort payments',
        ),
      ),
      path: '/budget/setup',
      Icon: details.budget.Icon,
    },
    {
      id: 'uncategorized',
      name: t('Uncategorized transactions'),
      keywords: words(t('no category, missing category')),
      path: '/categories/uncategorized',
      Icon: SvgInboxCheck,
    },
    // On the Payees page, which has neither on a phone.
    ...(payeesPath && !isNarrowWidth
      ? [
          {
            id: 'suggest-names',
            name: t('Suggest names'),
            keywords: words(
              t('payee names, clean up names, rename payees with AI, aliases'),
            ),
            path: payeesPath,
            Icon: details.payees.Icon,
          },
          {
            id: 'tidy-names',
            name: t('Tidy names from your bank'),
            keywords: words(t('bank names, clean up names, statement text')),
            path: payeesPath,
            Icon: details.payees.Icon,
          },
        ]
      : []),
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
    {
      id: 'settings-categories',
      name: t('Categories'),
      keywords: words(
        t(
          'add category, edit categories, rename categories, delete category, hide category, move category, category groups, standard categories, standard set, default categories, merge categories',
        ),
      ),
      path: '/settings/categories',
      Icon: SvgViewList,
    },
    ...(serverURL
      ? [
          setting(
            'budget-alerts',
            t('Budget alerts'),
            t('overspending, limits, thresholds, warnings, notify'),
          ),
          setting(
            'bill-alerts',
            t('Bill alerts'),
            t('overdue bills, low account, due soon, reminders, notify'),
          ),
          setting(
            'held-alerts',
            t('Bank sync alerts'),
            t('held back, bank changes, reconciled, notify'),
          ),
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
            'ai-all-names',
            t('Ask about every bank transaction'),
            t('send all names to AI, Venmo, Zelle, people, privacy'),
          ),
          setting(
            'market-data',
            t('Market data'),
            t('stock prices, ticker, Tiingo API key, Alpha Vantage, quotes'),
          ),
          setting(
            'ai-automatic',
            t('Categorize new transactions automatically'),
            t('auto categorize by default, AI categories, bank sync'),
          ),
          setting(
            'assistant-access',
            t('Assistant access'),
            t('read-only key, Claude, MCP, API key, command line'),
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
