import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';

// The demo budget in January 2017: it begins in June 2016, and Clothing,
// budgeted 30 a month, spent 894 in November and 1,434 in December.
test.describe('Budget table', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    await page.goto('/budget/table');
  });

  test.afterEach(async () => {
    await page?.close();
  });

  function row(name: string) {
    return page
      .getByRole('table', { name: 'Spending by category' })
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  }

  test('shows each category over the months before, and its year', async () => {
    // Six months fit at this width; the month chosen is not one of them.
    await expect(page.getByRole('button', { name: /^Open / })).toHaveText([
      'Jul 2016',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);
    const clothing = row('Clothing');
    await expect(
      clothing.getByRole('cell', { name: 'Over budget: 1,434' }),
    ).toBeVisible();
    await expect(clothing.getByRole('cell', { name: '894' })).toBeVisible();
    // Usual 84, over in 2 of the 7 finished months, and rising.
    await expect(
      clothing.getByRole('cell', { name: '84', exact: true }),
    ).toHaveCount(5);
    await expect(clothing.getByRole('cell', { name: '2 of 7' })).toBeVisible();
    await expect(clothing.getByRole('cell', { name: 'Up 857%' })).toBeVisible();
  });

  test('changes the budget of the month chosen', async () => {
    await page.getByRole('button', { name: /^Budgeted for Food/ }).click();
    const field = page.getByRole('textbox', { name: 'Budgeted for Food' });
    await field.fill('250');
    await field.press('Enter');
    await expect(
      row('Food').getByRole('button', { name: /^Budgeted for Food/ }),
    ).toHaveText('250.00');
  });

  test('narrows to the categories that need a look', async () => {
    await page.getByRole('button', { name: /^Rising/ }).click();
    await expect(row('Clothing')).toBeVisible();
    await expect(row('Food')).toHaveCount(0);
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await expect(row('Food')).toBeVisible();
  });

  test('keeps the classic table a link away', async () => {
    await page.getByRole('link', { name: 'classic table' }).click();
    await expect(page.getByTestId('budget-table')).toBeVisible();
  });
});
