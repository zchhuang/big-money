import { join } from 'path';

import type { Locator, Page } from '@playwright/test';

import { dragAbove } from './drag';
import { expect, test } from './fixtures';
import { AccountPage } from './page-models/account-page';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

/**
 * Adds four purchases to HSBC, "waiting 0" to "waiting 3". Two alike are
 * categorized in Review, which suggests the same for the third; the last has
 * no suggestion. Returns the account's ID.
 */
async function addWaiting(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: (name: string, args?: unknown) => Promise<never>;
    };
    type Named = { id: string; name: string; transfer_acct?: string };
    const accounts: Named[] = await send('accounts-get');
    const payees: Named[] = await send('payees-get');
    const categories: { list: Named[] } = await send('get-categories');
    const hsbc = accounts.find(({ name }) => name === 'HSBC')!.id;
    const [known, other] = payees.filter(payee => !payee.transfer_acct);
    const added = [known, known, known, other].map((payee, index) => ({
      id: crypto.randomUUID(),
      account: hsbc,
      payee: payee.id,
      date: `2016-12-${20 + index}`,
      amount: -1000 - index,
      notes: `waiting ${index}`,
    }));
    await send('transactions-batch-update', { added });
    const food = categories.list.find(({ name }) => name === 'Food')!.id;
    await send('categorization-approve', {
      items: added.slice(0, 2).map(({ id }) => ({ id, category: food })),
      seen: true,
    });
    return hsbc;
  });
}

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

  test('keeps the order account types are dragged into', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Accounts' })
      .click();
    const list = page.getByTestId('account-list');
    const headings = list.getByRole('link', {
      name: /^(Cash|Investments|Property|Loans)/,
    });
    await expect(headings.first()).toContainText('Cash');
    await dragAbove(
      page,
      list.getByRole('button', { name: /^Move Loans/ }),
      headings.first(),
    );
    await expect(headings.first()).toContainText('Loans');
    await expect(headings.nth(1)).toContainText('Cash');

    await page.reload();
    await expect(headings.first()).toContainText('Loans');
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

  test('filters with a button each, and shows what waits in Review', async () => {
    const button = (name: string | RegExp) =>
      page.getByTestId('filter-bar').getByRole('button', { name });
    accountPage = new AccountPage(page);
    const rows = accountPage.transactionTableRow;
    const figures = page.getByTestId('transaction-figures');
    const account = await addWaiting(page);

    await page.goto('/accounts');
    const list = page.getByTestId('account-list');
    await expect(
      list.getByRole('row', { name: 'HSBC', exact: true }),
    ).toContainText('2 to review');
    await expect(button('To review')).toHaveText('To review2');
    await expect(button('Needs category')).toHaveText('Needs category1');

    await button('To review').click();
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'waiting 2' })).toContainText(
      'Food ? check',
    );
    await expect(rows.filter({ hasText: 'waiting 3' })).toContainText(
      '? needs category',
    );
    await button('Needs category').click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('waiting 3');

    // Another account keeps the other filters.
    await button('Account').click();
    await page.getByPlaceholder('Find an account').fill('hsbc');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/accounts/${account}$`));
    await expect(accountPage.accountName).toHaveText('HSBC');
    await expect(rows).toHaveCount(1);

    await button('Amount').click();
    await page.getByRole('button', { name: 'Money in' }).click();
    await expect(page.getByText('No transactions match these')).toBeVisible();
    await page
      .getByRole('button', { name: 'Clear all filters' })
      .first()
      .click();
    await expect(button('Amount')).toHaveText('Amount');
    await expect(button('Needs category')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await button(/^Category/).click();
    await expect(
      page.getByRole('button', { name: /^Food/ }).last(),
    ).toContainText(/[1-9]/);
    await page.getByPlaceholder('Find a category').fill('foo');
    await page.keyboard.press('Enter');
    await expect(button(/^Category: Food/)).toBeVisible();
    await page.getByPlaceholder('Search').fill('waiting');
    await expect(figures).toContainText('2 transactions');
    await button('Clear the filter: Category').click();
    await expect(figures).toContainText('4 transactions');
  });

  test('categorizes all of what the filters show, and nothing else', async () => {
    await addWaiting(page);
    accountPage = new AccountPage(page);
    const rows = accountPage.transactionTableRow;
    const bar = page.getByTestId('filter-bar');

    // Two have a suggestion; only one of them is from this month.
    await page.evaluate(async () => {
      const { $send: send } = window as unknown as {
        $send: (name: string, args?: unknown) => Promise<never>;
      };
      type Item = { id: string; notes: string | null; account: string };
      type Payee = { id: string; transfer_acct?: string };
      const { items }: { items: Item[] } = await send('categorization-queue');
      const payees: Payee[] = await send('payees-get');
      await send('transactions-batch-update', {
        added: [
          {
            id: crypto.randomUUID(),
            account: items[0].account,
            payee: payees.find(payee => !payee.transfer_acct)!.id,
            date: '2017-01-01',
            amount: -4321,
            notes: 'waiting now',
          },
        ],
      });
    });
    await page.goto('/accounts');
    await bar.getByRole('button', { name: 'To review' }).click();
    await expect(rows.filter({ hasText: '? check' })).toHaveCount(2);
    await expect(rows).toHaveCount(3);
    await bar.getByRole('button', { name: 'Date' }).click();
    await page.getByRole('button', { name: 'This month' }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('waiting now');

    await page.getByRole('button', { name: 'Categorize all' }).click();
    await expect(page.getByText('No transactions match these')).toBeVisible();
    await page
      .getByRole('button', { name: 'Clear all filters' })
      .first()
      .click();
    await page.getByPlaceholder('Search').fill('waiting');
    await expect(rows).toHaveCount(5);
    const category = (notes: string) =>
      rows.filter({ hasText: notes }).getByTestId('category');
    await expect(category('waiting now')).toHaveText('Food');
    await expect(category('waiting 2')).toHaveText(/^Food \? check/);
    await expect(category('waiting 3')).toHaveText('? needs category');
  });

  test('reviews in a lane beside the table, and undoes with the app', async () => {
    const account = await addWaiting(page);
    accountPage = new AccountPage(page);
    const rows = accountPage.transactionTableRow;
    const row = (notes: string) => rows.filter({ hasText: notes });
    const category = (notes: string) => row(notes).getByTestId('category');
    const lane = page.getByRole('region', { name: 'Needs you' });

    // From 1800px wide the lane is docked beside the table.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/accounts/${account}`);
    await expect(lane).toContainText('2 need a category · HSBC');
    await expect(page.getByRole('button', { name: /^Needs you/ })).toHaveCount(
      0,
    );

    // A row with a suggestion takes it in place, in any account's table.
    await row('waiting 2').getByRole('button', { name: 'Accept Food' }).click();
    await expect(category('waiting 2')).toHaveText('Food');
    await expect(lane).toContainText('1 needs a category · HSBC');

    // The app's undo takes the choice back, and redo makes it again.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(category('waiting 2')).toHaveText(/^Food \? check/);
    await expect(lane).toContainText('2 need a category · HSBC');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(category('waiting 2')).toHaveText('Food');

    // Narrower, the lane is a drawer, opened from the header.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(lane).toHaveCount(0);
    await page.getByRole('button', { name: 'Needs you, 1 to review' }).click();
    await expect(lane).toContainText('1 needs a category · HSBC');
    await lane.getByRole('button', { name: 'Close' }).click();
    await expect(lane).toHaveCount(0);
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
    await accountPage.clickSelectAction('Edit', 'Date');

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
    await expect(accountPage.selectionBar).toContainText('2 selected');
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
      await accountPage.clickSelectAction('More', 'Make transfer');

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
