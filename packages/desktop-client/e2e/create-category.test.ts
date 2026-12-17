import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

test.describe('Creating a category where one is chosen', () => {
  let page: Page;
  let navigation: Navigation;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new Navigation(page);
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  const menu = () => page.getByTestId('autocomplete');

  test('creates one from the transaction table, and undo takes the choice back', async () => {
    const accountPage = await navigation.goToAccountPage('Ally Savings');
    await accountPage.waitFor();
    await accountPage.createSingleTransaction({
      payee: 'Home Depot',
      debit: '12.34',
      category: 'Food',
    });
    const cell = accountPage.transactionTableRow
      .first()
      .getByTestId('category');
    await expect(cell).toHaveText('Food');

    await cell.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Dog walker');
    await expect(menu()).toContainText('Create category "Dog walker"');
    await page.keyboard.press('Enter');
    await expect(menu()).toContainText('Choose a group for "Dog walker"');
    await page.keyboard.press('Enter');
    await expect(menu()).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(cell).toHaveText('Dog walker');

    // Out of the table, whose fields have an undo of their own.
    await accountPage.accountName.click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(cell).toHaveText('Food');
  });

  test('creates one for several selected transactions', async () => {
    const accountPage = await navigation.goToAccountPage('Ally Savings');
    await accountPage.waitFor();
    await accountPage.selectNthTransaction(0);
    await accountPage.selectNthTransaction(1);
    await page.keyboard.press('c');
    await menu().waitFor();
    await page.keyboard.type('vacation');
    await page.getByRole('option', { name: /"Travel"/ }).click();
    for (const index of [0, 1]) {
      await expect(
        accountPage.transactionTableRow.nth(index).getByTestId('category'),
      ).toHaveText('Travel');
    }
  });

  test('corrects the name the menu filled in, right after', async () => {
    const accountPage = await navigation.goToAccountPage('Ally Savings');
    await accountPage.waitFor();
    const cell = accountPage.transactionTableRow.nth(1).getByTestId('category');
    await cell.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('vacation');
    await page.getByRole('option', { name: /"Travel"/ }).click();
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByRole('textbox', { name: 'Category name' }).fill('Trips');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cell).toHaveText('Trips');
  });
});
