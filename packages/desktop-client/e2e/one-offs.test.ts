import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { keepOutsideTheMonth } from './outside-month-data';
import { ConfigurationPage } from './page-models/configuration-page';

test.describe('One-offs this year', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 1100 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('says nothing is kept outside the month before setup', async () => {
    await page.goto('/budget/one-offs');
    await expect(page.getByTestId('one-offs')).toContainText(
      'Nothing is kept outside the month yet.',
    );
  });

  test('leaves it out of the month, and tallies it by month', async () => {
    await keepOutsideTheMonth(page);
    await page.goto('/budget');

    // As before (see budget-over-time.test.ts): neither counts as spending.
    await expect(page.getByTestId('month-answer')).toHaveText(
      'Over by 26,265.00 once the bills are paid',
    );
    // The header, Cover and the months count no more than before either.
    await expect(page.getByRole('group', { name: 'Spent' })).toContainText(
      '135.00',
    );
    await expect(
      page.getByRole('button', { name: /^Cover Clothing/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^Cover Moved/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'Month by month' }),
    ).not.toContainText('5,975');
    const row = page.getByTestId('outside-the-month');
    await expect(row).toContainText('5,840.00');
    await expect(page).toMatchThemeScreenshots();

    await row.getByRole('link', { name: 'Outside the month' }).click();
    await expect(page).toHaveURL(/\/budget\/one-offs$/);
    await expect(page.getByTestId('one-offs-answer')).toHaveText(
      'Outside the month in 2017: 5,840.00',
    );
    await expect(page.getByTestId('one-offs')).toContainText(
      '840.00 was spent; 5,000.00 was moved to your own accounts.',
    );
    const table = page.getByRole('region', { name: 'By category and month' });
    await expect(
      table.getByRole('row', { name: /^One-offs/ }).getByRole('cell'),
    ).toHaveText(['840.00', ...Array(11).fill('·'), '840.00']);
    await expect(
      table.getByRole('row', { name: /^Moved to investments/ }),
    ).toContainText('5,000.00');
    await expect(page.getByTestId('one-offs')).toContainText(
      'New washing machine',
    );
    await expect(page).toMatchThemeScreenshots();

    await page.getByRole('button', { name: 'Previous year' }).click();
    await expect(page).toHaveURL(/year=2016/);
    await expect(page.getByTestId('one-offs-answer')).toHaveText(
      'Outside the month in 2016: 600.00',
    );
    const food = table.getByRole('row', { name: /^Food/ }).getByRole('cell');
    await expect(food).toHaveText([...Array(11).fill('·'), '600.00', '600.00']);
    await expect(page.getByTestId('one-offs')).toContainText(
      'Food, sorted as not usual',
    );
  });
});
