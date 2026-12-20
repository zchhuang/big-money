import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';

// The demo budget in January 2017. Clothing, budgeted 30, spent 84, 894 and
// 1,434 in its last three months: rising, to 804 a month.
test.describe('Budget check', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    await page.getByRole('link', { name: 'Table', exact: true }).click();
    await page.getByRole('link', { name: 'Check', exact: true }).click();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('lists the budgets that do not fit, and sets one', async () => {
    const rising = page.getByRole('region', { name: 'Rising' });
    await expect(rising.getByRole('rowheader')).toHaveText([
      'ClothingUsual Expenses',
    ]);
    // The last three months, 804 on average, plus 10%, rounded up.
    await rising
      .getByRole('button', { name: 'Budget 890.00 for Clothing' })
      .click();
    await expect(rising).toHaveCount(0);

    await page.getByRole('link', { name: 'Table', exact: true }).click();
    await expect(
      page.getByRole('button', { name: /^Budgeted for Clothing: 890\.00/ }),
    ).toBeVisible();
  });

  test('sets every suggestion in one step, which one undo takes back', async () => {
    const answer = page.getByTestId('check-answer');
    await expect(answer).not.toHaveText('Every budget matches how you spend.');
    await page
      .getByRole('button', { name: /^Set (the|\d+) suggested budgets?$/ })
      .click();
    await expect(
      page.getByRole('button', { name: /suggested budgets?$/ }),
    ).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(
      page.getByRole('button', { name: /suggested budgets?$/ }),
    ).toBeVisible();
  });
});
