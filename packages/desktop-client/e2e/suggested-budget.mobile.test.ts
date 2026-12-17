import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';
import { SuggestedBudgetPage } from './page-models/suggested-budget-page';
import { addSpendingHistory } from './spending-history';

test.describe('Mobile Suggested budget', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 375, height: 1700 });
    await page.goto('/');
    await new ConfigurationPage(page).createEmptyFile();
    await addSpendingHistory(page);
    await new MobileNavigation(page).goToBudgetOverTimePage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('fits a phone, and applies from the bar at its foot', async () => {
    const suggestedPage = new SuggestedBudgetPage(page);
    await suggestedPage.open();
    await expect(suggestedPage.amount('Rent')).toHaveValue('1,450.00');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await expect(page).toMatchThemeScreenshots();
    await suggestedPage.openCategory('Car');
    await expect(page.getByText('Sample Garage')).toBeVisible();
    await page.setViewportSize({ width: 375, height: 2100 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await expect(page).toMatchThemeScreenshots();
    await page.setViewportSize({ width: 375, height: 667 });
    await suggestedPage.apply(6);
  });
});
