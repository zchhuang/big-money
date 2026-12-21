import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { addUnusualPayments, addYearOfSpending } from './spending-history';

test.describe('Mobile: new payments that are not like the others', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await new ConfigurationPage(page).createEmptyFile();
    await addYearOfSpending(page);
    await addUnusualPayments(page);
    await page.goto('/accounts/to-review');
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('are answered under To review', async () => {
    const rows = page
      .getByRole('list', { name: 'Payments that are not like the others' })
      .getByRole('listitem');
    await expect(rows).toHaveCount(2);
    // Only the lane: the counts in the tabs around it load on their own.
    const lane = page.getByRole('region', { name: 'Needs you' });
    await expect(lane).toContainText('3 need a category');
    await expect(lane).toMatchThemeScreenshots();
    await rows
      .first()
      .getByRole('button', { name: /^Move outside the month/ })
      .click();
    await expect(rows).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(rows).toHaveCount(2);
  });
});
