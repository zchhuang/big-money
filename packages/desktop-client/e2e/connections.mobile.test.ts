import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import type { ConnectionsPage } from './page-models/connections-page';
import { MobileNavigation } from './page-models/mobile-navigation';

test.describe('Mobile Connections', () => {
  let page: Page;
  let navigation: MobileNavigation;
  let connectionsPage: ConnectionsPage;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new MobileNavigation(page);
    configurationPage = new ConfigurationPage(page);

    await page.setViewportSize({
      width: 350,
      height: 600,
    });

    await page.goto('/');
    await configurationPage.createTestFile();

    connectionsPage = await navigation.goToConnectionsPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('says the server needs Plaid keys and offers no other provider', async () => {
    await expect(
      page.getByRole('heading', { name: 'Connections' }),
    ).toBeVisible();
    await expect(connectionsPage.notSetUp).toBeVisible();
    await expect(connectionsPage.addByHandButton).toBeVisible();
    await expect(page.getByText(/GoCardless|SimpleFIN|Pluggy/)).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();
  });
});
