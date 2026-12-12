import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { AccountAuthPage } from './page-models/account-auth-page';
import {
  ConfigurationPage,
  localBudgetRow,
} from './page-models/configuration-page';

test.describe('The dev demo route', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.goto('/');
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('saves the demo on the server and keeps it in sync', async () => {
    await new ConfigurationPage(page).createTestFile();

    await expect(page.getByTestId('budget-name')).toHaveText('Test Budget');
    await expect(
      page.getByRole('button', { name: 'Server Sync' }),
    ).not.toContainText('Disabled');

    // In the list, this device's copy is the server's file, synced.
    await new AccountAuthPage(page).switchFile();
    await expect(localBudgetRow(page)).toContainText('Syncing');
  });
});
