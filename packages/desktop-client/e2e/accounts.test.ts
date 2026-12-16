import { join } from 'path';

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { AccountPage } from './page-models/account-page';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

test.describe('Accounts', () => {
  let page: Page;
  let navigation: Navigation;
  let configurationPage: ConfigurationPage;
  let accountPage: AccountPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new Navigation(page);
    configurationPage = new ConfigurationPage(page);

    await page.goto('/');
    await configurationPage.createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('creates a new account and views the initial balance transaction', async () => {
    accountPage = await navigation.createAccount({
      name: 'New Account',
      offBudget: false,
      balance: 100,
    });

    const transaction = accountPage.getNthTransaction(0);
    await expect(transaction.payee).toHaveText('Starting Balance');
    await expect(transaction.notes).toHaveText('');
    await expect(transaction.category).toHaveText('Starting Balances');
    await expect(transaction.debit).toHaveText('');
    await expect(transaction.credit).toHaveText('+100.00');
    await expect(page).toMatchThemeScreenshots();
  });

  test('account register widens amount columns for large balances', async () => {
    accountPage = await navigation.createAccount({
      name: 'Large Balance Account',
      offBudget: false,
      balance: 12345678.9,
    });

    const transaction = accountPage.getNthTransaction(0);
    await expect(transaction.credit).toHaveText('+12,345,678.90');

    const creditBox = await transaction.credit.boundingBox();
    expect(creditBox?.width).toBeGreaterThan(100); // default width is 100px

    await expect(page).toMatchThemeScreenshots();
  });

  test('closes an account', async () => {
    accountPage = await navigation.goToAccountPage('Roth IRA');

    await expect(accountPage.accountName).toHaveText('Roth IRA');

    const modal = await accountPage.clickCloseAccount();
    await modal.selectTransferAccount('Vanguard 401k');
    await expect(page).toMatchThemeScreenshots();
    await modal.closeAccount();

    await expect(accountPage.accountName).toHaveText('Closed: Roth IRA');
    await expect(page).toMatchThemeScreenshots();
  });

  test('lists accounts by type, with the same totals as Wealth', async () => {
    const wealthPage = await navigation.goToWealthPage();
    const figureOf = async (name: string) =>
      (await wealthPage
        .row(name)
        .first()
        .getByRole('cell')
        .last()
        .textContent())!;
    const cash = await figureOf('Cash');
    const netWorth = (await wealthPage.netWorth.textContent())!;

    await page.goto('/accounts');
    const list = page.getByTestId('account-list');
    accountPage = new AccountPage(page);
    await expect(
      list.getByRole('link', { name: 'All accounts' }),
    ).toContainText(netWorth);
    await expect(accountPage.accountBalance).toHaveText(netWorth);

    const type = list.getByRole('link', { name: /^Cash/ });
    await expect(type).toContainText(cash);
    await type.click();
    await expect(accountPage.accountName).toHaveText('Cash');
    await expect(accountPage.accountBalance).toHaveText(cash);
    await expect(accountPage.transactionTableRow.first()).toBeVisible();
    // The mortgage and the house have rows on the first page of everything.
    await expect(
      accountPage.transactionTableRow.filter({
        hasText: /Mortgage|House Asset/,
      }),
    ).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();

    // The address holds on a reload, and so do the older ones.
    await page.reload();
    await expect(accountPage.accountName).toHaveText('Cash');
    await page.goto('/accounts/onbudget');
    await expect(accountPage.accountName).toHaveText('On Budget Accounts');
    await list.getByRole('row', { name: /^HSBC/ }).click();
    await expect(accountPage.accountName).toHaveText('HSBC');
  });

  test('adds up what the page lists, and follows edits and the search', async () => {
    accountPage = await navigation.createAccount({
      name: 'Figures',
      offBudget: false,
      balance: 100,
    });
    const figures = page.getByTestId('transaction-figures');
    await expect(figures).toHaveText(
      '1 transactionout0.00in0.00starting balances+100.00',
    );

    await accountPage.createSingleTransaction({
      payee: '',
      notes: 'lunch',
      category: 'Food',
      debit: '12.34',
    });
    await accountPage.createSingleTransaction({
      payee: 'HSBC',
      notes: 'set aside',
      debit: '20.00',
    });
    await expect(figures).toHaveText(
      '3 transactionsout−12.34in0.00transfers−20.00starting balances+100.00',
    );
    await expect(accountPage.accountBalance).toHaveText('67.66');

    const lunch = accountPage.transactionTableRow.filter({ hasText: 'lunch' });
    await lunch.getByTestId('debit').click();
    const input = lunch.getByTestId('debit').getByRole('textbox');
    await input.selectText();
    await input.pressSequentially('15.00');
    await page.keyboard.press('Enter');
    await expect(figures).toContainText('out−15.00');

    await page.getByPlaceholder('Search').fill('lunch');
    await expect(figures).toHaveText('1 transactionout−15.00in0.00');
    await expect(page.getByText('Filtered balance:')).toContainText('15.00');
  });

  test('moves an account within its type with the keyboard', async () => {
    await page.goto('/accounts');
    const names = () =>
      page
        .getByTestId('account-list')
        .getByRole('treegrid', { name: 'Cash' })
        .getByRole('row')
        .evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')));
    await expect.poll(names).toHaveLength(4);
    const [first, second, ...rest] = await names();

    await page.getByRole('button', { name: `Drag ${first}` }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect.poll(names).toEqual([second, first, ...rest]);
  });

  test('right clicking an account in sidebar opens context menu', async () => {
    await navigation.rightClickAccount('Roth IRA');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Rename' })).toBeVisible();
  });

  test('right clicking a transaction row opens context menu', async () => {
    accountPage = await navigation.createAccount({
      name: 'New Account',
      offBudget: false,
      balance: 100,
    });

    await accountPage.rightClickNthTransaction(0);
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Delete' })).toBeVisible();
  });

  test('updates the running balance after editing a transaction amount', async () => {
    accountPage = await navigation.createAccount({
      name: 'Running balance',
      offBudget: false,
      balance: 0,
    });
    await accountPage.waitFor();
    await accountPage.createSingleTransaction({
      payee: '',
      notes: 'editable transaction',
      credit: '10.00',
    });

    await accountPage.setTransactionColumnVisibility('balance', true);

    const transaction = accountPage.getNthTransaction(0);
    await expect(transaction.balance).toHaveText('10.00');

    await transaction.credit.click();
    const creditInput = transaction.credit.getByRole('textbox');
    await creditInput.selectText();
    await creditInput.pressSequentially('25.00');
    await page.keyboard.press('Tab');

    await expect(transaction.balance).toHaveText('25.00');
  });

  test('bulk editing the date shows a properly formatted date picker', async () => {
    async function measure(locator: Locator) {
      const box = await locator.boundingBox();
      if (!box) {
        throw new Error('Could not measure the date picker modal');
      }
      return box;
    }

    accountPage = await navigation.goToAccountPage('Ally Savings');
    await accountPage.waitFor();

    await accountPage.selectNthTransaction(0);
    await accountPage.clickSelectAction('Date');

    const dialog = page.getByRole('dialog');
    const calendarGrid = dialog.locator('.react-aria-CalendarGrid');
    await expect(calendarGrid).toBeVisible();

    // The calendar is horizontally centered in the modal, not pinned to a side
    const dialogBox = await measure(dialog);
    const calendarGridBox = await measure(calendarGrid);
    const leftGap = calendarGridBox.x - dialogBox.x;
    const rightGap =
      dialogBox.x +
      dialogBox.width -
      (calendarGridBox.x + calendarGridBox.width);
    expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(2);

    // The calendar is fully visible even for months spanning six rows
    // (April 2017 relative to the pinned e2e date of January 2017)
    await dialog.getByRole('button', { name: 'Next month' }).click();
    await dialog.getByRole('button', { name: 'Next month' }).click();
    await dialog.getByRole('button', { name: 'Next month' }).click();
    await expect(dialog.locator('.calendar-header-title')).toHaveText(
      'April 2017',
    );

    const sixRowDialogBox = await measure(dialog);
    const sixRowGridBox = await measure(calendarGrid);
    expect(sixRowGridBox.y + sixRowGridBox.height).toBeLessThanOrEqual(
      sixRowDialogBox.y + sixRowDialogBox.height,
    );

    await expect(dialog).toMatchThemeScreenshots();

    // On a wide screen the modal keeps a bounded width instead of
    // stretching to fit the 100%-wide calendar grid
    await page.setViewportSize({ width: 2560, height: 1080 });
    const wideDialogBox = await measure(dialog);
    expect(wideDialogBox.width).toBeLessThanOrEqual(700);
  });

  test('shift-click range selection skips hidden reconciled transactions', async () => {
    accountPage = await navigation.createAccount({
      name: 'Range Select',
      offBudget: false,
      balance: 0,
    });
    await accountPage.waitFor();

    // Newest transactions are shown first, so the rows read
    // 'range-three' through 'range-one' from top to bottom.
    for (const note of ['one', 'two', 'three']) {
      await accountPage.createSingleTransaction({
        payee: '',
        notes: `range-${note}`,
        debit: '10.00',
      });
    }

    // A row is added after "Add" returns, and moves the ones under it: a click
    // begun before then would miss its cell.
    const rows = accountPage.transactionTableRow;
    await expect(rows).toHaveCount(3);

    // Mark the middle transaction as cleared and lock it via
    // reconciliation so it becomes reconciled.
    await accountPage.transactionTableRow
      .filter({ hasText: 'range-two' })
      .getByTestId('cleared')
      .click();

    await page.getByRole('button', { name: 'Reconcile' }).click();
    // The reconciliation amount is pre-filled with the cleared balance,
    // so submitting right away results in a zero difference.
    const reconcilePopover = page.locator('[data-popover]');
    await reconcilePopover.getByRole('textbox').waitFor();
    await reconcilePopover.getByRole('button', { name: 'Reconcile' }).click();
    await page.getByRole('button', { name: 'Lock transactions' }).click();

    // Showing the running balance keeps reconciled transactions loaded
    // even when they are hidden; they must still be excluded from
    // range selection.
    await accountPage.setTransactionColumnVisibility('balance', true);
    await accountPage.accountMenuButton.click();
    await page
      .getByRole('button', { name: 'Hide reconciled transactions' })
      .click();

    // Counted, because the table is empty while it loads.
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'range-two' })).toHaveCount(0);

    // Shift-click from the first to the last visible transaction.
    await accountPage.transactionTableRow
      .filter({ hasText: 'range-three' })
      .getByTestId('select')
      .click();
    await accountPage.transactionTableRow
      .filter({ hasText: 'range-one' })
      .getByTestId('select')
      .click({ modifiers: ['Shift'] });

    // Only the two visible transactions should be selected — not the
    // hidden reconciled one in between.
    await expect(accountPage.selectButton).toHaveText('2 transactions');
  });

  test.describe('On Budget Accounts', () => {
    // Reset filters
    test.afterEach(async () => {
      await accountPage.removeFilter(0);
    });

    test('creates a transfer from two existing transactions', async () => {
      accountPage = await navigation.goToAccountPage('On budget');
      await accountPage.waitFor();

      await expect(accountPage.accountName).toHaveText('On Budget Accounts');

      await accountPage.filterByNote('Test Acc Transfer');

      await accountPage.createSingleTransaction({
        account: 'Ally Savings',
        payee: '',
        notes: 'Test Acc Transfer',
        category: 'Food',
        debit: '34.56',
      });

      await accountPage.createSingleTransaction({
        account: 'HSBC',
        payee: '',
        notes: 'Test Acc Transfer',
        category: 'Food',
        credit: '34.56',
      });

      // Wait for both newly created transactions to actually be in the
      // transaction list before selecting them. A bare waitForTimeout(100)
      // here is not enough under parallel CI load: the second
      // createSingleTransaction's row may still be mounting when the
      // selection clicks land, so the selection doesn't stick and the
      // 'Make transfer' button (rendered only when items are selected)
      // never appears.
      await expect(accountPage.getNthTransaction(1).payee).toBeVisible();

      await accountPage.selectNthTransaction(0);
      await accountPage.selectNthTransaction(1);
      await accountPage.clickSelectAction('Make transfer');

      let transaction = accountPage.getNthTransaction(0);
      await expect(transaction.payee).toHaveText('Ally Savings');
      await expect(transaction.category).toHaveText('Transfer');
      await expect(transaction.credit).toHaveText('+34.56');
      await expect(transaction.account).toHaveText('HSBC');

      transaction = accountPage.getNthTransaction(1);
      await expect(transaction.payee).toHaveText('HSBC');
      await expect(transaction.category).toHaveText('Transfer');
      await expect(transaction.debit).toHaveText('−34.56');
      await expect(transaction.account).toHaveText('Ally Savings');
    });
  });

  test.describe('Import Transactions', () => {
    test.beforeEach(async () => {
      accountPage = await navigation.createAccount({
        name: 'CSV import',
        offBudget: false,
        balance: 0,
      });
      await accountPage.waitFor();
    });

    async function importCsv(screenshot = false) {
      const fileChooserPromise = page.waitForEvent('filechooser');
      await accountPage.page
        .getByRole('button', { name: 'Import', exact: true })
        .click();

      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles(join(__dirname, 'data/test.csv'));

      const importButton = accountPage.page.getByRole('button', {
        name: /Import \d+ transactions/,
      });

      await importButton.waitFor({ state: 'visible' });

      if (screenshot) await expect(page).toMatchThemeScreenshots();

      await importButton.click();

      await expect(importButton).not.toBeVisible();
    }

    test('imports transactions from a CSV file', async () => {
      await importCsv(true);
    });

    test('preserves QIF categories in preview and imported transactions', async () => {
      const fileChooserPromise = page.waitForEvent('filechooser');
      await accountPage.page
        .getByRole('button', { name: 'Import', exact: true })
        .click();

      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles(join(__dirname, 'data/qif-categories.qif'));

      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Food', { exact: true })).toBeVisible();
      await expect(dialog.getByText('Income', { exact: true })).toBeVisible();

      await dialog
        .getByRole('button', { name: 'Import 2 transactions' })
        .click();

      const expense = accountPage.transactionTableRow.filter({
        hasText: 'QIF Cafe',
      });
      const income = accountPage.transactionTableRow.filter({
        hasText: 'QIF Salary',
      });
      await expect(expense.getByTestId('category')).toHaveText('Food');
      await expect(income.getByTestId('category')).toHaveText('Income');
    });

    test('import csv file twice', async () => {
      await importCsv(false);

      const fileChooserPromise = page.waitForEvent('filechooser');
      await accountPage.page
        .getByRole('button', { name: 'Import', exact: true })
        .click();

      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles(join(__dirname, 'data/test.csv'));

      const importButton = accountPage.page.getByRole('button', {
        name: /Import \d+ transactions/,
      });

      await importButton.waitFor({ state: 'visible' });

      await expect(page).toMatchThemeScreenshots();

      await expect(importButton).toBeDisabled();
      expect(await importButton.innerText()).toMatch(/Import 0 transactions/);

      await accountPage.page.getByRole('button', { name: 'Close' }).click();

      await expect(importButton).not.toBeVisible();
    });

    test('imports a new transaction when an unchecked match has the same amount', async () => {
      async function openCsv(content: string) {
        const fileChooserPromise = page.waitForEvent('filechooser');
        await accountPage.page
          .getByRole('button', { name: 'Import', exact: true })
          .click();
        const fileChooser = await fileChooserPromise;
        await fileChooser.setFiles({
          name: 'same-amount.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(content),
        });
        return page.getByRole('dialog');
      }

      let dialog = await openCsv(
        'Date,Payee,Notes,Amount\n2024-08-02,Netflix,,-8.99\n',
      );
      await dialog
        .getByRole('button', { name: 'Import 1 transactions' })
        .click();
      await expect(dialog).not.toBeVisible();

      // Netflix matches the existing transaction; Corner Coffee is new.
      dialog = await openCsv(
        'Date,Payee,Notes,Amount\n' +
          '2024-08-02,Netflix,Subscription,-8.99\n' +
          '2024-07-31,Corner Coffee,Latte,-8.99\n',
      );
      await expect(dialog.getByText('Corner Coffee')).toBeVisible();

      // Uncheck the Netflix row: merge -> import as new -> skip
      const netflixCheckbox = dialog
        .getByTestId('row')
        .filter({ hasText: 'Netflix' })
        .getByRole('checkbox');
      await netflixCheckbox.click();
      await netflixCheckbox.click();
      await dialog
        .getByRole('button', { name: 'Import 1 transactions' })
        .click();
      await expect(dialog).not.toBeVisible();

      await expect(
        accountPage.transactionTableRow.filter({ hasText: 'Corner Coffee' }),
      ).toBeVisible();
      await expect(
        accountPage.transactionTableRow.filter({ hasText: 'Subscription' }),
      ).toHaveCount(0);
    });

    test('import notes checkbox is not shown for CSV files', async () => {
      const fileChooserPromise = page.waitForEvent('filechooser');
      await accountPage.page
        .getByRole('button', { name: 'Import', exact: true })
        .click();

      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles(join(__dirname, 'data/test.csv'));

      // Verify the import notes checkbox is not visible for CSV files
      const importNotesCheckbox = page.getByRole('checkbox', {
        name: 'Import notes from file',
      });
      await expect(importNotesCheckbox).not.toBeVisible();

      // Import the transactions
      const importButton = page.getByRole('button', {
        name: /Import \d+ transactions/,
      });
      await importButton.click();

      // Verify the transactions were imported
      await expect(importButton).not.toBeVisible();
    });
  });
});
