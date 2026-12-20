import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import type { BudgetOverTimePage } from './page-models/budget-over-time-page';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

// The demo budget in January 2017: Food 400, Clothing 60 over, To budget 0.
test.describe('Budget over time', () => {
  let page: Page;
  let budgetPage: BudgetOverTimePage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 1100 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    budgetPage = await new Navigation(page).goToBudgetOverTimePage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('shows every month, each group and its categories', async () => {
    await expect(budgetPage.month).toHaveText('January 2017');
    await expect(budgetPage.budgeted('Food')).toHaveText('400.00');
    await expect(budgetPage.left('Clothing')).toContainText('−60.00');
    await expect(budgetPage.spent).toContainText('135.00');
    // 3,030 budgeted, less 135 spent and 29,160 of bills still due.
    await expect(page.getByTestId('month-answer')).toHaveText(
      'Over by 26,265.00 once the bills are paid',
    );
    await expect(page.getByRole('region', { name: 'Still due' })).toContainText(
      'Phone bills',
    );
    await expect(page).toMatchThemeScreenshots();
  });

  test('is centered on a window wider than it needs', async () => {
    await page.setViewportSize({ width: 3440, height: 1000 });
    const content = page.getByTestId('budget-over-time');
    const title = page
      .getByRole('main')
      .locator('xpath=preceding-sibling::*[1]')
      .getByText('Budget', { exact: true });

    await expect(async () => {
      const box = (await content.boundingBox())!;
      expect(box.x).toBeGreaterThan(400);
      expect(Math.abs(3440 - box.width - 2 * box.x)).toBeLessThanOrEqual(1);
      expect((await title.boundingBox())!.x).toBe(box.x);
    }).toPass();
    await expect(page).toMatchThemeScreenshots();
  });

  test('changes the month from the chart, the arrows and back', async () => {
    await budgetPage.months
      .getByRole('button', { name: /^November 2016/ })
      .click();
    await expect(budgetPage.month).toHaveText('November 2016');
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(budgetPage.month).toHaveText('October 2016');
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(budgetPage.month).toHaveText('November 2016');
    await page.getByRole('button', { name: 'Back to this month' }).click();
    await expect(budgetPage.month).toHaveText('January 2017');
  });

  test('assigns an amount, and keeps it when escape is pressed', async () => {
    await budgetPage.assign('Food', '425.50');
    await expect(budgetPage.budgeted('Food')).toHaveText('425.50');
    await expect(budgetPage.toBudget).toHaveText('−25.50');

    await budgetPage.budgeted('Food').click();
    const field = page.getByRole('textbox', { name: 'Budgeted for Food' });
    await field.fill('1');
    await field.press('Escape');
    await expect(budgetPage.budgeted('Food')).toHaveText('425.50');
  });

  test('moves what is left to another category', async () => {
    await budgetPage.left('Restaurants').click();
    await page
      .getByRole('button', { name: 'Transfer to another category' })
      .click();
    await budgetPage.fillMove('100');
    await budgetPage.pickCategory('General');
    await expect(budgetPage.budgeted('Restaurants')).toHaveText('200.00');
    await expect(budgetPage.budgeted('General')).toHaveText('600.00');
  });

  test('covers the overspent category, and the gold button goes', async () => {
    const cover = page.getByRole('button', { name: /^Cover Clothing/ });
    await cover.click();
    await budgetPage.pickCategory('General');
    await expect(budgetPage.left('Clothing')).toHaveText('0.00');
    await expect(budgetPage.budgeted('General')).toHaveText('440.00');
    await expect(cover).toHaveCount(0);
  });

  test('gives the money to budget to a category', async () => {
    await budgetPage.assign('Food', '300');
    await expect(budgetPage.toBudget).toHaveText('100.00');
    await budgetPage.toBudget.click();
    await page.getByRole('button', { name: 'Move to a category' }).click();
    await budgetPage.fillMove('100');
    await budgetPage.pickCategory('Gift');
    await expect(budgetPage.budgeted('Gift')).toHaveText('175.00');
    await expect(budgetPage.toBudget).toHaveText('0.00');
  });

  test('fills the whole month at once, and undoes it', async () => {
    await page.getByRole('button', { name: 'Fill the month' }).click();
    await page.getByRole('button', { name: 'Set budgets to zero' }).click();
    await expect(budgetPage.budgeted('Food')).toHaveText('0.00');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(budgetPage.budgeted('Food')).toHaveText('400.00');
  });

  test('opens the transactions behind a figure', async () => {
    await page.getByRole('button', { name: 'Transactions in Food' }).click();
    await page.waitForURL('**/accounts');
    await expect(page.getByText('Online store').first()).toBeVisible();
  });

  test('shares its month with the table', async () => {
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('link', { name: 'Table', exact: true }).click();
    await expect(page.getByTestId('budget-year-grid')).toBeVisible();
    // The grid's months are the ones before the month chosen.
    await expect(
      page.getByRole('button', { name: 'Open November 2016' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Open December 2016' }),
    ).toHaveCount(0);
  });

  test('reads a tracking budget, and fills its month', async () => {
    const navigation = new Navigation(page);
    const settingsPage = await navigation.goToSettingsPage();
    await settingsPage.useBudgetType('Tracking');
    budgetPage = await navigation.goToBudgetOverTimePage();
    await expect(budgetPage.root.getByText('Projected savings')).toBeVisible();
    await expect(budgetPage.toBudget).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Cover / })).toHaveCount(0);

    await budgetPage.assign('Food', '250');
    await expect(budgetPage.budgeted('Food')).toHaveText('250.00');
    await page.getByRole('button', { name: 'Fill the month' }).click();
    await page.getByRole('button', { name: 'Set budgets to zero' }).click();
    await expect(budgetPage.budgeted('Food')).toHaveText('0.00');
  });
});
