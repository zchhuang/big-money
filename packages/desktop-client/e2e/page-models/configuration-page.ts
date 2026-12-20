import { expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';

import { AccountAuthPage } from './account-auth-page';
import { BudgetPage } from './budget-page';
import { getOwnerCredentials } from './owner';

export class ConfigurationPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Signs in as the run's owner when the page shows Log in, and leaves the
   * page on the budget list.
   */
  async signIn() {
    const auth = new AccountAuthPage(this.page);
    // Signed in, the app lists the budgets or opens one.
    const budgetName = this.page.getByTestId('budget-name');
    const signedIn = this.page
      .getByText('Files', { exact: true })
      .or(budgetName);
    await auth.logInHeading.or(signedIn).first().waitFor({ timeout: 60_000 });
    if (await auth.logInHeading.isVisible()) {
      const { email, password } = getOwnerCredentials();
      await auth.logIn(email, password);
      await signedIn.first().waitFor();
    }
    // An open budget would reopen on the next load and hide `/dev/demo`.
    if (await budgetName.isVisible()) {
      await auth.switchFile();
    }
  }

  /**
   * Signs in as the run's owner, then makes the demo budget on the server
   * and opens it.
   */
  async createTestFile() {
    await this.signIn();
    return this.openDemo();
  }

  /**
   * As `createTestFile`, and loads an invented investor into the
   * owner's profile (`/dev/demo?portfolio=1`). Only the portfolio project's
   * server has the financial store on.
   */
  async createPortfolioTestFile() {
    await this.signIn();
    return this.openDemo('/dev/demo?portfolio=1');
  }

  /** Signs in and makes a new, empty budget on the server. */
  async createEmptyFile() {
    await this.signIn();
    const uploaded = waitForBudgetUpload(this.page.context());
    await this.page.getByRole('button', { name: 'Create new file' }).click();
    const [budgetPage] = await Promise.all([
      goFromHomeToBudget(this.page),
      uploaded,
    ]);
    return budgetPage;
  }

  /**
   * Opens `/dev/demo` (dev and e2e builds only), which makes the demo budget
   * for the signed-in account, saves it on the server, turns sync on, and
   * only then shows it, on the Wealth home page; then goes to Budget's table,
   * where most tests start. No budget may be open: the app would reopen it
   * instead.
   */
  async openDemo(path = '/dev/demo') {
    await this.page.goto(path);
    return goFromHomeToBudget(this.page);
  }
}

/**
 * A budget opens on Wealth, on both widths. Waits for it, then goes to
 * Budget through the top bar or the phone's tabs, and on to its classic
 * table, where most tests start.
 */
export async function goFromHomeToBudget(page: Page) {
  await page.waitForURL('**/wealth', { timeout: 60_000 });
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Budget', exact: true })
    .click();
  await page.getByRole('link', { name: 'Table', exact: true }).click();
  await page.getByRole('link', { name: 'classic table' }).click();
  // The link sits where the classic table has figures: no hover on them.
  await page.mouse.move(0, 0);
  const budgetPage = new BudgetPage(page);
  await budgetPage.waitFor({ timeout: 60_000 });
  return budgetPage;
}

/**
 * Resolves on the next successful response from the server at this path.
 * The app's backend runs in a worker, whose requests only the context sees.
 */
function waitForServerResponse(context: BrowserContext, path: string) {
  return context.waitForEvent('response', {
    predicate: response =>
      new URL(response.url()).pathname === path && response.ok(),
    timeout: 60_000,
  });
}

/** Resolves when the app has saved a budget file on the server. */
export function waitForBudgetUpload(context: BrowserContext) {
  return waitForServerResponse(context, '/sync/upload-user-file');
}

/**
 * The budget list's row for this device's copy of a budget. The run's owner
 * has every test's demo on the server, each named "Test Budget"; only this
 * device's copy is not waiting to be downloaded.
 */
export function localBudgetRow(page: Page, name = 'Test Budget') {
  return page
    .getByRole('grid', { name: 'Budget files' })
    .getByRole('row')
    .filter({ hasText: name })
    .filter({ hasNotText: 'Available for download' });
}

/**
 * Opens this device's copy of a budget from the budget list. The list
 * refreshes from the server several times after a tab opens, and a refresh
 * between pointer down and up cancels the row's press, so click until the
 * budget opens, as a user would.
 */
export async function openLocalBudget(page: Page, name = 'Test Budget') {
  await expect(async () => {
    if (await page.getByTestId('budget-name').isVisible()) {
      return;
    }
    await localBudgetRow(page, name).click({ timeout: 5_000 });
    await page.getByTestId('budget-name').waitFor({ timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
}
