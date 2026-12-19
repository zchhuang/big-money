import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { BudgetOverTimePage } from './page-models/budget-over-time-page';
import { BudgetSetupPage } from './page-models/budget-setup-page';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import { addYearOfSpending } from './spending-history';

test.describe('Budget setup', () => {
  let page: Page;
  let setupPage: BudgetSetupPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1440, height: 1300 });
    await page.goto('/');
    await new ConfigurationPage(page).createEmptyFile();
    await addYearOfSpending(page);
    await new Navigation(page).goToBudgetOverTimePage();
    await expect(page).toMatchThemeScreenshots();
    setupPage = new BudgetSetupPage(page);
    await setupPage.open();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('sorts a year of spending, and the amounts follow', async () => {
    await expect(setupPage.headline).toContainText('A usual month came to');
    await expect(
      setupPage.root.getByRole('list', { name: 'Spending by month' }),
    ).toHaveAccessibleName('Spending by month');
    await expect(
      setupPage.root
        .getByRole('list', { name: 'Spending by month' })
        .getByRole('listitem'),
    ).toHaveCount(12);
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Sort the payments');
    await expect(setupPage.headline).toHaveText('7 of 7 left to sort');
    // Nothing is chosen until the person chooses.
    await expect(
      setupPage.root.getByRole('button', { pressed: true }),
    ).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Amounts');
    // Unsorted, the repair is left out as suggested and the premium spread.
    await expect(setupPage.amount('Car')).toHaveValue('60.00');
    await expect(setupPage.amount('Insurance')).toHaveValue('95.00');
    await expect(setupPage.amount('Investing')).toHaveValue('0.00');

    await setupPage.next('Back');
    await setupPage.choose('Sample Garage', 'Usual');
    await setupPage.choose('Sample Insurer', 'One-off');
    await setupPage.next('Amounts');
    // (5 × 60 + 900) / 6 = 200, and 10% more; a one-off is not spread.
    await expect(setupPage.amount('Car')).toHaveValue('220.00');
    await expect(setupPage.amount('Insurance')).toHaveValue('0.00');
    await setupPage.openCategory('Home upkeep');
    await expect(
      page.getByRole('region', { name: 'About Home upkeep' }),
    ).toContainText('Sample Plumbing');
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Review the change');
    await expect(
      setupPage.root.getByRole('checkbox', {
        name: /Also move the past one-off into Outside the month/,
      }),
    ).not.toBeChecked();
    await expect(page).toMatchThemeScreenshots();
  });

  // Writes through `budget/setup` (W9.3 T2).
  test('sets up the month in one change, and Undo takes it back', async () => {
    await setupPage.next('Sort the payments');
    await setupPage.next('Take the suggestions for the 7 left');
    await expect(setupPage.headline).toHaveText('All sorted');
    await setupPage.next('Amounts');
    await setupPage.amount('Groceries').fill('480');
    await setupPage.amount('Groceries').press('Enter');
    await setupPage.next('Review the change');
    await setupPage.next('Set up budget');
    await expect(setupPage.headline).toHaveText(
      'Budget set up for January 2017',
    );
    await expect(page).toMatchThemeScreenshots();

    await setupPage.next('Open the budget');
    const budgetPage = new BudgetOverTimePage(page);
    await budgetPage.waitFor();
    await budgetPage.openGroup('Food');
    await expect(budgetPage.budgeted('Groceries')).toHaveText('480.00');
    // Past one-offs stay in their categories: the box was not ticked.
    await expect(
      page.getByRole('button', { name: 'Set up from your spending' }),
    ).toHaveCount(0);

    // Undo also returns to the page the change was made on, as in the app.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(setupPage.root).toBeVisible();
    await new Navigation(page).goToBudgetOverTimePage();
    await budgetPage.waitFor();
    await budgetPage.openGroup('Food');
    await expect(
      page.getByRole('button', { name: 'Set up from your spending' }),
    ).toBeVisible();
    await expect(budgetPage.budgeted('Groceries')).toHaveText('0.00');
  });
});
