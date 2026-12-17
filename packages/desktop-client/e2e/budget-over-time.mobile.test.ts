import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import type { BudgetOverTimePage } from './page-models/budget-over-time-page';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';

test.describe('Mobile Budget over time', () => {
  let page: Page;
  let budgetPage: BudgetOverTimePage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 375, height: 1500 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    budgetPage = await new MobileNavigation(page).goToBudgetOverTimePage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('opens the group that needs attention, and others on a press', async () => {
    await expect(budgetPage.left('Clothing')).toBeVisible();
    await expect(budgetPage.left('Cell')).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();

    const bills = budgetPage.group('Bills');
    await bills.getByRole('button').first().click();
    await expect(budgetPage.left('Cell')).toBeVisible();
    // Seven months fit the group's row.
    const row = await bills.boundingBox();
    const last = await bills
      .getByRole('button', { name: /^January 2017/ })
      .boundingBox();
    expect(last!.x + last!.width).toBeLessThanOrEqual(row!.x + row!.width);
  });

  test('assigns an amount with a way to undo it', async () => {
    await budgetPage.assign('Food', '410');
    await expect(budgetPage.budgeted('Food')).toHaveText('410.00');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(budgetPage.budgeted('Food')).toHaveText('400.00');
  });

  test('covers an overspent category', async () => {
    await page.getByRole('button', { name: /^Cover Clothing/ }).click();
    await budgetPage.pickCategory('General');
    await expect(budgetPage.left('Clothing')).toHaveText('0.00');
  });
});
