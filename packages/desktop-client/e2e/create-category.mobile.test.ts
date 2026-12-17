import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';

test.describe('Mobile: creating a category where one is chosen', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('creates one by touch for a new transaction', async () => {
    const entryPage = await new MobileNavigation(
      page,
    ).goToTransactionEntryPage();
    await entryPage.fillAmount('12.34');
    const field = page.getByTestId('category-field');
    await field.tap();

    const picker = page.getByTestId('category-autocomplete-modal');
    await picker.getByRole('combobox').locator('input').fill('Dog walker');
    await picker
      .getByRole('option', { name: 'Create category "Dog walker"' })
      .tap();
    await expect(picker).toContainText('Choose a group for "Dog walker"');
    await picker.getByRole('option').first().tap();

    await expect(picker).toBeHidden();
    await expect(field).toContainText('Dog walker');
  });
});
