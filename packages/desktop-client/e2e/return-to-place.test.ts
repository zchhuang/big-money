import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

test.describe('Returning to a page', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('opens the view of Budget and Wealth last used', async () => {
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const budget = nav.getByRole('link', { name: 'Budget' });
    const wealth = nav.getByRole('link', { name: 'Wealth' });

    // The demo opens on Budget's table.
    await wealth.click();
    await page.getByRole('link', { name: 'What moved it' }).click();
    await expect(page).toHaveURL(/\/wealth\/moved$/);

    await budget.click();
    await expect(page).toHaveURL(/\/budget\/table$/);
    // The address changes before the page shows; until then the tabs
    // still belong to Wealth, where its link goes to the first view.
    await expect(budget).toHaveAttribute('aria-current', 'page');
    await wealth.click();
    await expect(page).toHaveURL(/\/wealth\/moved$/);

    // From within the page, its link goes to the first view.
    await wealth.click();
    await expect(page).toHaveURL(/\/wealth$/);
  });

  test('keeps the search in Rules', async () => {
    const rulesPage = await new Navigation(page).goToRulesPage();
    await rulesPage.searchFor('Dominion');
    const rows = page.getByTestId('row').filter({ hasText: 'Dominion' });
    await expect(rows).toHaveCount(1);

    await page.getByRole('link', { name: 'Tags', exact: true }).click();
    await page.getByRole('link', { name: 'Rules', exact: true }).click();
    await expect(page.getByPlaceholder('Filter rules...')).toHaveValue(
      'Dominion',
    );
    await expect(
      page.getByTestId('row').filter({ hasText: 'Fast' }),
    ).toHaveCount(0);
  });
});
