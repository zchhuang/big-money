import type { Locator, Page } from '@playwright/test';

import { BudgetOverTimePage } from './budget-over-time-page';
import { ConnectionsPage } from './connections-page';
import { MobileAccountPage } from './mobile-account-page';
import { MobileAccountsPage } from './mobile-accounts-page';
import { MobileBudgetPage } from './mobile-budget-page';
import { MobilePayeesPage } from './mobile-payees-page';
import { MobileReportsPage } from './mobile-reports-page';
import { MobileRulesPage } from './mobile-rules-page';
import { MobileSchedulesPage } from './mobile-schedules-page';
import { MobileTransactionEntryPage } from './mobile-transaction-entry-page';
import { PortfolioPage } from './portfolio-page';
import { SettingsPage } from './settings-page';
import { WealthPage } from './wealth-page';

// Wealth, Budget and Accounts are tabs in the bottom bar; every other page is
// a link on the More page, which the bar's More tab opens. The Accounts tab
// opens on all transactions, with the account list one tab over.
const PAGES = {
  Budget: { route: '/budget', tab: 'Budget' },
  Wealth: { route: '/wealth', tab: 'Wealth' },
  Accounts: { route: '/accounts/all', tab: 'Accounts' },
  Transaction: { route: '/transactions/new', moreLink: 'Add transaction' },
  Schedules: { route: '/schedules', moreLink: 'Schedules' },
  Portfolio: { route: '/portfolio', moreLink: 'Portfolio' },
  Settings: { route: '/settings', moreLink: 'Settings' },
} satisfies Record<
  string,
  { route: string; tab: string } | { route: string; moreLink: string }
>;

type PageName = keyof typeof PAGES;

export class MobileNavigation {
  readonly page: Page;
  readonly heading: Locator;
  readonly navbar: Locator;
  readonly morePageLinks: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole('heading');
    this.navbar = page.getByRole('navigation', { name: 'Main navigation' });
    this.morePageLinks = page.getByRole('navigation', { name: 'More pages' });
  }

  async navigateToPage<T extends { waitFor: Locator['waitFor'] }>(
    pageName: PageName,
    pageModelFactory: () => T,
  ): Promise<T> {
    const pageInstance = pageModelFactory();

    const target = PAGES[pageName];
    if (this.page.url().endsWith(target.route)) {
      // Already on the page.
      return pageInstance;
    }

    if ('tab' in target) {
      await this.navbar
        .getByRole('link', { name: target.tab, exact: true })
        .click();
    } else {
      await this.navbar.getByRole('link', { name: /^More/ }).click();
      await this.morePageLinks
        // A count may follow the name, as in "Schedules, 2 overdue payments".
        .getByRole('link', {
          name: new RegExp(`^${target.moreLink}(\\s*,|$)`),
        })
        .click();
    }

    await pageInstance.waitFor();
    return pageInstance;
  }

  async goToBudgetOverTimePage() {
    return await this.navigateToPage(
      'Budget',
      () => new BudgetOverTimePage(this.page),
    );
  }

  /** The classic table of one month, under Budget's Table. */
  async goToBudgetPage() {
    const budgetPage = new MobileBudgetPage(this.page);
    if (this.page.url().endsWith('/budget/classic')) return budgetPage;
    await this.goToBudgetOverTimePage();
    await this.page.getByRole('link', { name: 'Table', exact: true }).click();
    await this.page.getByRole('link', { name: 'classic table' }).click();
    // The link sits where the classic table has figures: no hover on them.
    await this.page.mouse.move(0, 0);
    await budgetPage.waitFor();
    return budgetPage;
  }

  async goToWealthPage() {
    return await this.navigateToPage('Wealth', () => new WealthPage(this.page));
  }

  /** The account list: the Accounts tab, then its Accounts view. */
  async goToAccountsPage() {
    const accountsPage = new MobileAccountsPage(this.page);
    if (this.page.url().endsWith('/accounts')) return accountsPage;
    await this.navbar
      .getByRole('link', { name: /^Accounts/ })
      .first()
      .click();
    await this.page
      .getByRole('navigation', { name: 'Accounts views' })
      .getByRole('link', { name: 'Accounts', exact: true })
      .click();
    await accountsPage.waitFor();
    return accountsPage;
  }

  async goToUncategorizedPage() {
    // The Categorize button is in the budget page's uncategorized banner.
    await this.goToBudgetPage();
    const button = this.page.getByRole('button', { name: 'Categorize' });
    await button.click();

    return new MobileAccountPage(this.page);
  }

  async goToTransactionEntryPage() {
    return await this.navigateToPage(
      'Transaction',
      () => new MobileTransactionEntryPage(this.page),
    );
  }

  /** By address: no menu links to Reports while it is hidden. */
  async goToReportsPage() {
    await this.page.goto('/reports');
    const reportsPage = new MobileReportsPage(this.page);
    await reportsPage.waitFor();
    return reportsPage;
  }

  async goToPayeesPage() {
    const settingsPage = await this.goToSettingsPage();
    await settingsPage.goToSection('Payees');

    const payeesPage = new MobilePayeesPage(this.page);
    await payeesPage.waitFor();
    return payeesPage;
  }

  async goToSchedulesPage() {
    return this.navigateToPage(
      'Schedules',
      () => new MobileSchedulesPage(this.page),
    );
  }

  async goToRulesPage() {
    const settingsPage = await this.goToSettingsPage();
    await settingsPage.goToSection('Rules');

    const rulesPage = new MobileRulesPage(this.page);
    await rulesPage.waitFor();
    return rulesPage;
  }

  async goToConnectionsPage() {
    const settingsPage = await this.goToSettingsPage();
    await settingsPage.goToSection('Connections');

    const connectionsPage = new ConnectionsPage(this.page);
    await connectionsPage.waitFor();
    return connectionsPage;
  }

  async goToPortfolioPage() {
    return await this.navigateToPage(
      'Portfolio',
      () => new PortfolioPage(this.page),
    );
  }

  async goToSettingsPage() {
    return await this.navigateToPage(
      'Settings',
      () => new SettingsPage(this.page),
    );
  }
}
