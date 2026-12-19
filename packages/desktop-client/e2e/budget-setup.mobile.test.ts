import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { BudgetSetupPage } from './page-models/budget-setup-page';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';
import { addYearOfSpending } from './spending-history';

test.describe('Mobile Budget setup', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 375, height: 1800 });
    await page.goto('/');
    await new ConfigurationPage(page).createEmptyFile();
    await addYearOfSpending(page);
    await new MobileNavigation(page).goToBudgetOverTimePage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('takes one step a screen, from the bar at its foot', async () => {
    await expect(page).toMatchThemeScreenshots();
    const setupPage = new BudgetSetupPage(page);
    await setupPage.open();
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(375);
    await fits();
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Sort the payments');
    await fits();
    const choice = setupPage
      .choices('Sample Garage')
      .getByRole('button', { name: 'Usual' });
    expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Amounts');
    await setupPage.openCategory('Car');
    // Its details open under the row, with the repair that was left out.
    await expect(
      setupPage.root.getByText('Sample Garage, Oct 2016'),
    ).toBeVisible();
    await fits();
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Review the change');
    await fits();
    await expect(page).toMatchThemeScreenshots();
  });
});
