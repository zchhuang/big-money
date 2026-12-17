import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import type { PayeesPage } from './page-models/payees-page';

test.describe('Payees', () => {
  let page: Page;
  let configurationPage: ConfigurationPage;
  let navigation: Navigation;
  let payeesPage: PayeesPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new Navigation(page);
    configurationPage = new ConfigurationPage(page);

    // Navigate to the root URL and create a fresh test file
    await page.goto('/');
    await configurationPage.createTestFile();

    // Navigate to the Payees page before each test
    payeesPage = await navigation.goToPayeesPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('checks the payees page visuals', async () => {
    // This is a simple visual check to ensure the page loads
    await expect(page).toMatchThemeScreenshots();

    // Try searching for "Fast Internet" or "Home Depot," etc.
    await payeesPage.searchFor('Fast Internet');
    // Screenshot check after searching
    await expect(page).toMatchThemeScreenshots();
  });

  test('shows Fast Internet in the payee list', async () => {
    await payeesPage.searchFor('Fast Internet');
    await expect(page.getByText('Fast Internet')).toBeVisible();
  });

  test('shows "Create rule" text for a payee', async () => {
    await payeesPage.searchFor('Deposit');
    await expect(page.getByText('Create rule')).toBeVisible();
  });

  test('filters out unrelated payees', async () => {
    await payeesPage.searchFor('asdfasdf-nonsense');

    // Get the text 'No payees' matching the search from the page
    const noPayeesMessage = page.locator('text=No payees').first();

    // Assert it is visible
    await expect(noPayeesMessage).toBeVisible();
  });

  test('right clicking a payee opens context menu', async () => {
    await payeesPage.searchFor('Fast Internet');
    await payeesPage.rightClickNthPayee(0);
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole('button', { name: 'Create rule' }),
    ).toBeVisible();
  });

  // Each row gets its own amount, or an import would match an earlier one.
  let imported = 0;
  async function importPayees(...names: string[]) {
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const lines = names.map(name => `2016-12-05,${name},-${++imported}.00`);
    await (
      await fileChooserPromise
    ).setFiles({
      name: 'card.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(['Date,Payee,Amount', ...lines, ''].join('\n')),
    });
    const importButton = page.getByRole('button', {
      name: /Import \d+ transactions?/,
    });
    await importButton.click();
    await expect(importButton).not.toBeVisible();
  }

  test('gives every store one tidy payee, found by the bank name after a rename', async () => {
    const accountPage = await navigation.createAccount({
      name: 'Card',
      offBudget: false,
      balance: 0,
    });
    await accountPage.waitFor();
    await importPayees('SQ *BLUE BTL 0423', 'SQ *BLUE BTL 0777');
    const rows = accountPage.transactionTableRow;
    await expect(rows.filter({ hasText: 'Blue Btl' })).toHaveCount(2);

    payeesPage = await navigation.goToPayeesPage();
    await payeesPage.searchFor('Blue');
    await page.getByTestId('table').getByText('Blue Btl').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Blue Bottle');
    await page.keyboard.press('Enter');
    await expect(page.getByText(/1 associated rule/)).toBeVisible();

    await navigation.goToAccountPage('Card');
    await accountPage.waitFor();
    await importPayees('SQ *BLUE BTL 0999');
    await expect(rows.filter({ hasText: 'Blue Bottle' })).toHaveCount(3);

    await page.getByPlaceholder('Search').fill('btl 0777');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Blue Bottle');
  });

  test('tidies payees that were there before, and takes it back', async () => {
    const tidy = page.getByLabel('Tidy names from your bank');
    const row = (name: string) =>
      page.getByTestId('table').getByText(name, { exact: true });
    // Saved before it shows, so not `uncheck()`.
    await tidy.click();
    await expect(tidy).not.toBeChecked();
    const accountPage = await navigation.createAccount({
      name: 'Card',
      offBudget: false,
      balance: 0,
    });
    await accountPage.waitFor();
    await importPayees('SQ *BLUE BTL 0423', 'DEPOT #0001', 'DEPOT #0002');

    await navigation.goToPayeesPage();
    await expect(row('Sq *Blue Btl 0423')).toBeVisible();
    await tidy.click();
    await expect(row('Blue Btl')).toBeVisible();
    // Two payees would share this name, so that takes a press.
    await expect(row('Depot #0001')).toBeVisible();

    await page.getByRole('button', { name: 'Rename all' }).click();
    await expect(page.getByText(/^Renamed 2 payees\..*joined/)).toBeVisible();
    await expect(row('Depot')).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(row('Depot #0002')).toBeVisible();

    await page.getByRole('button', { name: 'Undo the tidied names' }).click();
    await expect(row('Sq *Blue Btl 0423')).toBeVisible();
  });

  test('a right-click acts on the payee under it, not on ticked ones elsewhere', async () => {
    const row = (name: string) =>
      page.getByTestId('row').filter({ hasText: name });
    const tick = async (name: string) => {
      await row(name).hover();
      await row(name).getByTestId('select').click();
    };
    const deleteFromMenu = async (name: string) => {
      await row(name).click({ button: 'right' });
      await page
        .getByRole('menu')
        .getByRole('button', { name: 'Delete' })
        .click();
    };
    await tick('Deposit');
    await tick('Kroger');

    await deleteFromMenu('Movies');
    await expect(row('Movies')).toHaveCount(0);
    await expect(row('Deposit')).toHaveCount(1);
    await expect(row('Kroger')).toHaveCount(1);

    // On a ticked payee it still acts on all of them.
    await deleteFromMenu('Deposit');
    await expect(row('Deposit')).toHaveCount(0);
    await expect(row('Kroger')).toHaveCount(0);
    await expect(row('Publix')).toHaveCount(1);
  });
});
