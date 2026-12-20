import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { AccountPage } from './account-page';
import { BudgetOverTimePage } from './budget-over-time-page';
import { BudgetPage } from './budget-page';
import { ConnectionsPage } from './connections-page';
import { PayeesPage } from './payees-page';
import { PortfolioPage } from './portfolio-page';
import { ReportsPage } from './reports-page';
import { RulesPage } from './rules-page';
import { SchedulesPage } from './schedules-page';
import { SettingsPage } from './settings-page';
import { WealthPage } from './wealth-page';

type AccountEntry = {
  name: string;
  balance: number;
  offBudget: boolean;
};

/**
 * Click a React Aria <Button> via a programmatic browser-side click.
 *
 * React Aria components re-render on focus state changes (`data-focused`,
 * `data-focus-visible`). Under parallel CI load, Playwright's `.click()`
 * stability check often sees the DOM node get detached and re-mounted
 * mid-action, leading to "element was detached from the DOM, retrying"
 * loops that exhaust the test timeout.
 *
 * `dispatchEvent('click')` is documented to skip stability checks but
 * dispatches a generic `Event` that React Aria's pointer-based onPress
 * does not respond to, so it doesn't actually activate the button.
 *
 * Calling `.click()` inside `page.evaluate` runs synchronously in the
 * browser: querySelector + click happen in one JS task with no CDP
 * roundtrip in between, so React has no chance to re-render between
 * resolution and click. HTMLElement.click() dispatches a real MouseEvent
 * that React Aria handles correctly.
 */
async function clickReactAriaButton(locator: Locator): Promise<void> {
  await locator.evaluate((el: HTMLElement) => el.click());
}

/**
 * Fill a React-controlled input via the native value setter + input event.
 *
 * React's controlled inputs respond to `input` events to update state.
 * Playwright's `.fill()` clears + types, dispatching multiple events that
 * each cause React Aria's input wrappers to re-render. Under load this
 * loops indefinitely as `.fill()`'s editability check keeps seeing
 * detached nodes.
 *
 * The native value setter pattern (https://stackoverflow.com/q/23892547)
 * sets the value once and dispatches a single input event. React
 * processes one state update and one re-render, then the input is stable.
 */
async function fillReactInput(locator: Locator, value: string): Promise<void> {
  await locator.evaluate((el, val) => {
    const input = el as HTMLInputElement;
    // oxlint-disable-next-line typescript/unbound-method -- documented React-controlled-input pattern
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, val);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

export class Navigation {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * On an account page of a wide window the accounts are listed beside it.
   * Elsewhere they live in a floating panel that the top bar's "Account
   * navigation" button opens.
   */
  async openAccountNavigation() {
    const list = this.page.getByTestId('account-list');
    const toggle = this.page.getByRole('button', {
      name: 'Account navigation',
    });
    const panel = this.page.getByRole('dialog', {
      name: 'Account navigation',
    });
    // One press must open it. Callers that navigate wait for the new route
    // first (see goToAccountPage), because the panel closes on every route
    // change and would swallow a press made while one is still pending.
    // The button can also go away under the press, when the page that opens
    // has the list; then there is nothing left to press.
    await expect(async () => {
      if ((await list.isVisible()) || (await panel.isVisible())) return;
      await toggle.click({ timeout: 2_000 });
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass();
    return (await list.isVisible()) ? list : panel;
  }

  async closeAccountNavigation() {
    const panel = this.page.getByRole('dialog', {
      name: 'Account navigation',
    });
    if (await panel.isVisible()) {
      await this.page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
    }
  }

  async goToAccountPage(accountName: string) {
    const panel = await this.openAccountNavigation();
    const name = new RegExp(`^${accountName}`);
    // In the list an account is a row that can be dragged.
    const link = panel
      .getByRole('link', { name })
      .or(panel.getByRole('row', { name }));
    await expect(link).toBeVisible();
    const href =
      (await link.getAttribute('href')) ??
      (await link.getAttribute('data-href'));
    // Click in the browser: the account rows re-render while balances load,
    // so Playwright's stability check can keep retrying a normal click.
    await link.evaluate((el: HTMLElement) => el.click());

    // Wait for the route to settle (a route change also closes the panel) so
    // the next step does not race the navigation. Opening the account already
    // shown changes no route, so close the panel in that case.
    if (href) {
      await this.page.waitForURL(url => url.pathname === href);
    }
    await this.closeAccountNavigation();

    return new AccountPage(this.page);
  }

  /** Pages that are not tabs are links in the "…" menu after the tabs. */
  async openMorePages() {
    await this.page
      .getByTestId('app-navigation')
      .getByRole('button', { name: /more pages/i })
      .click();
    return this.page.getByRole('navigation', { name: 'More pages' });
  }

  private async openMorePage(name: string) {
    const pages = await this.openMorePages();
    // A count may follow the name, as in "Schedules, 2 overdue payments".
    await pages
      .getByRole('link', { name: new RegExp(`^${name}(\\s*,|$)`) })
      .click();
    // Off the bar: the pointer is still where it last clicked.
    await this.page.mouse.move(0, 0);
  }

  /** By address: no menu links to Reports while it is hidden. */
  async goToReportsPage() {
    await this.page.goto('/reports');
    // Off the cards: the pointer is still where it last clicked.
    await this.page.mouse.move(0, 0);

    return new ReportsPage(this.page);
  }

  async goToBudgetOverTimePage() {
    await this.page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Budget', exact: true })
      .click();

    const overTimePage = new BudgetOverTimePage(this.page);
    await overTimePage.waitFor();
    return overTimePage;
  }

  /** The classic table of one or more months, under Budget's Table. */
  async goToBudgetPage() {
    await this.goToBudgetOverTimePage();
    await this.page.getByRole('link', { name: 'Table', exact: true }).click();
    await this.page.getByRole('link', { name: 'classic table' }).click();
    // The link sits where the classic table has figures: no hover on them.
    await this.page.mouse.move(0, 0);

    const budgetPage = new BudgetPage(this.page);
    await budgetPage.waitFor({ state: 'visible' });
    return budgetPage;
  }

  async goToSchedulesPage() {
    await this.openMorePage('Schedules');

    return new SchedulesPage(this.page);
  }

  async goToRulesPage() {
    const settingsPage = await this.goToSettingsPage();
    await settingsPage.goToSection('Rules');

    return new RulesPage(this.page);
  }

  async goToPayeesPage() {
    const settingsPage = await this.goToSettingsPage();
    await settingsPage.goToSection('Payees');

    return new PayeesPage(this.page);
  }

  async goToConnectionsPage() {
    const settingsPage = await this.goToSettingsPage();
    await settingsPage.goToSection('Connections');

    const connectionsPage = new ConnectionsPage(this.page);
    await connectionsPage.waitFor();
    return connectionsPage;
  }

  async goToPortfolioPage() {
    await this.page.getByRole('link', { name: 'Portfolio' }).click();

    const portfolioPage = new PortfolioPage(this.page);
    await portfolioPage.waitFor();
    return portfolioPage;
  }

  async goToWealthPage() {
    await this.page.getByRole('link', { name: 'Wealth', exact: true }).click();

    const wealthPage = new WealthPage(this.page);
    await wealthPage.waitFor();
    return wealthPage;
  }

  async goToSettingsPage() {
    await this.openMorePage('Settings');

    return new SettingsPage(this.page);
  }

  async createAccount(data: AccountEntry) {
    await this.openAccountNavigation();
    await this.page.getByRole('button', { name: 'Add account' }).click();
    // The app first offers to connect through Plaid or to add one by hand.
    await this.page
      .getByRole('button', { name: 'Add an account by hand' })
      .click();

    // Wait for the form heading to confirm it is fully mounted before
    // touching any fields.
    await this.page
      .getByRole('heading', { name: 'Create Local Account' })
      .waitFor({ state: 'visible' });

    await fillReactInput(
      this.page.getByRole('textbox', { name: 'Name' }),
      data.name,
    );
    await fillReactInput(this.page.getByLabel('Balance'), String(data.balance));

    if (data.offBudget) {
      await this.page.getByLabel('Off budget').click();
    }

    await clickReactAriaButton(
      this.page.getByRole('button', { name: 'Create', exact: true }),
    );

    const accountPage = new AccountPage(this.page);
    await accountPage.waitFor();
    if (data.balance !== 0) {
      await accountPage.transactionTableRow.first().waitFor();
    }
    return accountPage;
  }

  async clickOnNoServer() {
    await this.page.getByRole('button', { name: 'No server' }).click();
  }

  async rightClickAccount(accountName: string) {
    await this.openAccountNavigation();
    await this.page
      .getByRole('link', { name: new RegExp(`^${accountName}`) })
      .click({ button: 'right' });
  }

  async rightClickBudgetName() {
    await this.page.getByTestId('budget-name').click({ button: 'right' });
  }
}
