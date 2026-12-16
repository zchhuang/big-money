import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';

test.describe('Mobile Wealth', () => {
  let page: Page;
  let navigation: MobileNavigation;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new MobileNavigation(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    await navigation.goToWealthPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('opens a group to its accounts, and an account in two taps', async () => {
    const savings = page.getByRole('link', { name: 'Ally Savings' });
    await expect(savings).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();

    await page.getByRole('button', { name: 'Cash' }).click();
    await savings.click();
    await page.waitForURL('**/accounts/**');
    await expect(page.getByText('Ally Savings').first()).toBeVisible();
  });

  test('explains what moved it, one bar a row', async () => {
    await page.setViewportSize({ width: 375, height: 1500 });
    await page.getByRole('link', { name: 'What moved it' }).click();
    const bars = page.getByRole('list', { name: 'What moved net worth' });
    await expect(bars.getByRole('listitem').first()).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Largest changes' }),
    ).toContainText('Online store');
    await expect(page).toMatchThemeScreenshots();
  });

  test('keeps Accounts one tap past More, and opens Reports by address', async () => {
    const tabs = navigation.navbar.getByRole('link');
    await expect(tabs).toHaveText(['Wealth', 'Budget', 'Review', /^More/]);
    await navigation.goToAccountsPage();
    await expect(page).toHaveURL(/\/accounts$/);
    await tabs.filter({ hasText: 'More' }).click();
    await expect(
      navigation.morePageLinks.getByRole('link', { name: /^Schedules/ }),
    ).toBeVisible();
    await expect(
      navigation.morePageLinks.getByRole('link', { name: 'Reports' }),
    ).toHaveCount(0);
    await navigation.goToReportsPage();
    await expect(page).toHaveURL(/\/reports/);
  });
});
