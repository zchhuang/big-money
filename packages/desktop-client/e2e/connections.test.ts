import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import type { ConnectionsPage } from './page-models/connections-page';
import { Navigation } from './page-models/navigation';

test.describe('Connections', () => {
  let page: Page;
  let navigation: Navigation;
  let connectionsPage: ConnectionsPage;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new Navigation(page);
    configurationPage = new ConfigurationPage(page);

    await page.goto('/');
    await configurationPage.createTestFile();

    connectionsPage = await navigation.goToConnectionsPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('says the server needs Plaid keys and offers no other provider', async () => {
    await expect(connectionsPage.notSetUp).toBeVisible();
    await expect(
      page.getByRole('link', { name: /Read the Plaid setup guide/ }),
    ).toBeVisible();
    await expect(page.getByText(/GoCardless|SimpleFIN|Pluggy/)).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();
  });

  test('adds an account by hand from Connections', async () => {
    await connectionsPage.addByHandButton.click();
    await expect(
      page.getByRole('heading', { name: 'Create Local Account' }),
    ).toBeVisible();
  });

  test('brings old Bank Sync addresses to Connections, keeping the query', async () => {
    await page.goto('/settings/bank-sync');
    await expect(page).toHaveURL(/\/settings\/connections$/);
    await expect(connectionsPage.notSetUp).toBeVisible();

    // Alerts link to one connection by its query.
    await page.goto('/bank-sync?connection=fixture-item');
    await expect(page).toHaveURL(/\/connections\?connection=fixture-item$/);
    await expect(connectionsPage.notSetUp).toBeVisible();
  });

  test('Add account offers Plaid or by hand, and Plaid opens Connections', async () => {
    await navigation.openAccountNavigation();
    await page.getByRole('button', { name: 'Add account' }).click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('button', { name: 'Add an account by hand' }),
    ).toBeVisible();
    await expect(dialog.getByText(/GoCardless|SimpleFIN|Pluggy/)).toHaveCount(
      0,
    );
    await expect(page).toMatchThemeScreenshots();

    await dialog.getByRole('button', { name: 'Connect an account' }).click();
    await expect(page).toHaveURL(/\/connections$/);
  });

  test("an account offers no link to Actual's bank-sync providers", async () => {
    const accountPage = await navigation.goToAccountPage('Ally Savings');
    await expect(
      page.getByRole('button', { name: /^(Refresh|Bank Sync)$/ }),
    ).toHaveCount(0);
    await accountPage.accountMenuButton.click();
    await expect(
      page.getByRole('menu').getByRole('button', { name: 'Close account' }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('menu')
        .getByRole('button', { name: /Link account|Unlink account/ }),
    ).toHaveCount(0);
  });
});
