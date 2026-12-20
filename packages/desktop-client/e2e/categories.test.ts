import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';

test.describe('Categories', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    const configurationPage = new ConfigurationPage(page);
    await page.goto('/');
    await configurationPage.createTestFile();
    await page.getByRole('link', { name: 'Edit categories' }).click();
    await expect(page).toHaveURL(/\/settings\/categories$/);
  });

  test.afterEach(async () => {
    await page?.close();
  });

  function categoryIn(group: string, name: string) {
    return page
      .getByRole('list', { name: `Categories in ${group}`, exact: true })
      .getByRole('listitem', { name, exact: true });
  }
  async function openMenu(name: string) {
    await page
      .getByRole('button', { name: `More for ${name}`, exact: true })
      .click();
  }
  async function choose(item: string) {
    await page
      .locator('[data-popover]')
      .getByRole('button', { name: item, exact: true })
      .click();
  }

  test('adds, renames and moves, and the budget follows', async () => {
    await page.getByRole('button', { name: 'Add group' }).click();
    await page.getByRole('textbox', { name: 'New group name' }).fill('Pets');
    await page.keyboard.press('Enter');
    await page
      .getByRole('textbox', { name: 'New category in Pets' })
      .fill('Vetr');
    await page.keyboard.press('Enter');
    await expect(categoryIn('Pets', 'Vetr')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Rename Vetr' }).click();
    const field = page.getByRole('textbox', { name: 'New name for Vetr' });
    await expect(field).toBeFocused();
    await field.fill('Vet');
    await page.keyboard.press('Enter');
    await expect(categoryIn('Pets', 'Vet')).toBeVisible();

    await openMenu('Clothing');
    await choose('Move to group…');
    await choose('Pets');
    await expect(categoryIn('Pets', 'Clothing')).toBeVisible();
    await expect(categoryIn('Usual Expenses', 'Clothing')).toHaveCount(0);

    await page.goto('/budget/classic');
    const table = page.getByTestId('budget-table');
    await expect(table.getByText('Pets', { exact: true })).toBeVisible();
    await expect(
      table.getByTestId('category-name').filter({ hasText: /^Vet$/ }),
    ).toBeVisible();
  });

  test('deletes one with transactions into another, and takes it back', async () => {
    await openMenu('Restaurants');
    await choose('Delete');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Transfer to:')).toBeVisible();
    await dialog.getByPlaceholder('Select category...').fill('Food');
    await page.getByTestId('Food-category-item').click();
    await dialog.getByRole('button', { name: 'Delete' }).click();

    await expect(categoryIn('Usual Expenses', 'Restaurants')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(categoryIn('Usual Expenses', 'Restaurants')).toBeVisible();

    // Its transactions came back with it, so deleting it still asks.
    await openMenu('Restaurants');
    await choose('Delete');
    await expect(dialog.getByText('Transfer to:')).toBeVisible();
  });
});
