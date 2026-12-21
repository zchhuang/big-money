import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import { SuggestedBudgetPage } from './page-models/suggested-budget-page';
import { addSpendingHistory } from './spending-history';

test.describe('Suggested budget', () => {
  let page: Page;
  let suggestedPage: SuggestedBudgetPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 1300 });
    await page.goto('/');
    await new ConfigurationPage(page).createEmptyFile();
    await addSpendingHistory(page);
    await new Navigation(page).goToBudgetOverTimePage();
    suggestedPage = new SuggestedBudgetPage(page);
    await suggestedPage.open();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('budgets a month from the ones before, as one change', async () => {
    await expect(suggestedPage.headline).toContainText('A usual month costs');
    await expect(suggestedPage.amount('Rent')).toHaveValue('1,450.00');
    // A usual month is 447.50; the repair in September is not in Car's 60.
    await expect(suggestedPage.amount('Groceries')).toHaveValue('495.00');
    await expect(suggestedPage.amount('Car')).toHaveValue('60.00');
    // 270 a quarter.
    await expect(suggestedPage.amount('Insurance')).toHaveValue('90.00');
    await expect(page).toMatchThemeScreenshots();

    await suggestedPage.tick('Car').click();
    await suggestedPage.amount('Groceries').fill('480');
    await suggestedPage.amount('Groceries').press('Enter');
    const budgetPage = await suggestedPage.apply(5);
    await budgetPage.openGroup('Living');
    await budgetPage.openGroup('Home');
    await expect(budgetPage.budgeted('Groceries')).toHaveText('480.00');
    await expect(budgetPage.budgeted('Rent')).toHaveText('1,450.00');

    // Undo goes back to where the change was made, and takes all of it back.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(suggestedPage.tick('Groceries')).toBeChecked();
    await page
      .getByRole('navigation', { name: 'Up' })
      .getByRole('link', { name: 'Budget' })
      .click();
    await budgetPage.openGroup('Living');
    await budgetPage.openGroup('Home');
    await expect(budgetPage.budgeted('Groceries')).toHaveText('0.00');
    await expect(budgetPage.budgeted('Rent')).toHaveText('0.00');
  });

  test('shows what was out of line, and counts it when asked', async () => {
    const about = page.getByRole('region', { name: 'About Car' });
    await expect(about).toContainText('Sample Garage');
    await about.getByRole('button', { name: 'Count it' }).click();
    // (6 × 60 + 840) / 6 = 200, and 10% more.
    await expect(suggestedPage.amount('Car')).toHaveValue('220.00');
    await expect(suggestedPage.headline).toContainText('2,538');
    await suggestedPage.openCategory('Groceries');
    await expect(
      page.getByRole('region', { name: 'About Groceries' }),
    ).toContainText('It is steady, between 412 and 478.');
    await expect(page).toMatchThemeScreenshots();

    // It is remembered when the page is opened again.
    await page.reload();
    await expect(suggestedPage.amount('Car')).toHaveValue('220.00');
    await expect(about.getByRole('button', { name: 'Count it' })).toBeVisible();
    await about.getByRole('button', { name: 'Leave it out' }).click();
    await expect(suggestedPage.amount('Car')).toHaveValue('60.00');
  });

  test('is centered on a window wider than it needs', async () => {
    await page.setViewportSize({ width: 3440, height: 1100 });
    await expect(async () => {
      const box = (await suggestedPage.root.boundingBox())!;
      expect(box.x).toBeGreaterThan(400);
      expect(Math.abs(3440 - box.width - 2 * box.x)).toBeLessThanOrEqual(1);
    }).toPass();
    await expect(page).toMatchThemeScreenshots();
  });
});
