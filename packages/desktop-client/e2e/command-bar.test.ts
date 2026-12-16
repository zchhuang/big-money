import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';

test.describe('Command bar', () => {
  let page: Page;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    configurationPage = new ConfigurationPage(page);

    await page.goto('/');
    await configurationPage.createTestFile();

    // Move mouse to corner of the screen;
    // sometimes the mouse hovers on a budget element thus rendering an input box
    // and this breaks screenshot tests
    await page.mouse.move(0, 0);

    // ensure page is loaded
    await expect(page.getByTestId('budget-table')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add group' })).toBeVisible({
      timeout: 10000,
    });
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('Check the command bar visuals', async () => {
    // Open the command bar
    await page.keyboard.press('ControlOrMeta+k');
    const commandBar = page.getByRole('combobox', {
      name: 'Search the app',
    });

    await expect(commandBar).toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    // Close the command bar
    await page.keyboard.press('Escape');
    await expect(commandBar).not.toBeVisible();
  });

  test('Check the command bar search works correctly', async () => {
    await page.keyboard.press('ControlOrMeta+k');

    const commandBar = page.getByRole('combobox', {
      name: 'Search the app',
    });

    await expect(commandBar).toBeVisible();
    await expect(commandBar).toHaveValue('');

    // Reports is hidden, so no page matches it.
    await commandBar.fill('reports');
    await expect(
      page.getByText('Nothing in the app has that name.'),
    ).toBeVisible();

    // Search and navigate to Wealth
    await commandBar.fill('wealth');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('net-worth')).toBeVisible();

    // Navigate to schedule page
    await page.keyboard.press('ControlOrMeta+k');
    // Wealth, Budget, Accounts, Portfolio, Review, then Schedules
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('option', { name: 'Schedules', selected: true }),
    ).toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('button', {
        name: 'Add new schedule',
      }),
    ).toBeVisible();
  });

  test('Finds settings, transactions and other words for a page', async () => {
    const search = page.getByRole('combobox', { name: 'Search the app' });

    await page.getByRole('button', { name: 'Search the app' }).click();
    await search.fill('net worth');
    await expect(page.getByRole('option').first()).toContainText('Wealth');

    await search.fill('backup key');
    await page.keyboard.press('Enter');
    await expect(page.locator('#setting-server-backups')).toBeFocused();

    // A payee's transactions, then another search while they are open
    await page.keyboard.press('ControlOrMeta+k');
    await search.fill('kroger');
    await page.keyboard.press('Enter');
    await expect(page.getByText('payee is Kroger')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+k');
    await search.fill('zzz nothing');
    await page.keyboard.press('Enter');
    await expect(page.getByPlaceholder('Search')).toHaveValue('zzz nothing');
    await expect(page.getByText('payee is Kroger')).not.toBeVisible();

    // A category's transactions, in the table grouped by day
    await page.keyboard.press('ControlOrMeta+k');
    await search.fill('clothing');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('button', { name: 'Category: Clothing' }),
    ).toBeVisible();
    await expect(page.getByPlaceholder('Search')).toHaveValue('');
  });
});
