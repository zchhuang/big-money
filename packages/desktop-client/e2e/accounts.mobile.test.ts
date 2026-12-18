import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';

test.describe('Mobile Accounts', () => {
  let page: Page;
  let navigation: MobileNavigation;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new MobileNavigation(page);
    configurationPage = new ConfigurationPage(page);

    await page.setViewportSize({
      width: 350,
      height: 600,
    });
    await page.goto('/');
    await configurationPage.createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('opens the accounts page and asserts on balances', async () => {
    const accountsPage = await navigation.goToAccountsPage();
    await accountsPage.waitFor();

    const account = await accountsPage.getNthAccount(1);

    await expect(account.name).toHaveText('Ally Savings');
    await expect(account.balance).toHaveText('7,653.00');
    await expect(page).toMatchThemeScreenshots();
  });

  test('opens individual account page and checks that filtering is working', async () => {
    const accountsPage = await navigation.goToAccountsPage();
    await accountsPage.waitFor();

    const accountPage = await accountsPage.openNthAccount(0);
    await accountPage.waitFor();

    await expect(accountPage.heading).toHaveText('Bank of America');
    await expect(accountPage.transactionList).toBeVisible();
    expect(await accountPage.getBalance()).toBeGreaterThan(0);
    await expect(accountPage.noTransactionsMessage).not.toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    await accountPage.searchByText('nothing should be found');
    await expect(accountPage.noTransactionsMessage).toBeVisible();
    await expect(accountPage.transactions).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();

    await accountPage.clearSearch();
    await expect(accountPage.transactions).not.toHaveCount(0);

    await accountPage.searchByText('Kroger');
    await expect(accountPage.transactions).not.toHaveCount(0);
    // The unfiltered list is also non-empty, so wait until only matches remain.
    await expect(
      accountPage.transactions.filter({ hasNotText: 'Kroger' }),
    ).toHaveCount(0);
    await expect(page).toMatchThemeScreenshots();
  });

  test('filters transactions across accounts, and keeps the filters on Back', async () => {
    const entryPage = await navigation.goToTransactionEntryPage();
    await entryPage.fillAmount('12.34');
    // Click anywhere to cancel active edit.
    await entryPage.header.click();
    await entryPage.fillField(page.getByTestId('account-field'), 'HSBC');
    await entryPage.createTransaction();

    const accountsPage = await navigation.goToAccountsPage();
    await accountsPage.waitFor();

    const accountPage = await accountsPage.openAllTransactions();
    await accountPage.waitFor();
    await expect(page).toMatchThemeScreenshots();

    await accountPage.filters
      .getByRole('button', { name: 'Needs category' })
      .click();
    await expect(
      accountPage.transactions.filter({ hasNotText: '? needs category' }),
    ).toHaveCount(0);
    await expect(accountPage.transactions).not.toHaveCount(0);
    await expect(accountPage.figures).toContainText('transaction');
    const figures = (await accountPage.figures.textContent()) ?? '';
    await expect(page).toMatchThemeScreenshots();

    await accountPage.transactions.first().click();
    await page.getByTestId('transaction-form').waitFor();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await accountPage.waitFor();
    await expect(accountPage.figures).toHaveText(figures);

    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(accountPage.figures).not.toHaveText(figures);
  });

  test('undoes a deletion from its message', async () => {
    const accountsPage = await navigation.goToAccountsPage();
    await accountsPage.waitFor();
    const accountPage = await accountsPage.openNthAccount(0);
    await accountPage.waitFor();
    await expect(accountPage.figures).toContainText('156 transactions');
    const figures = (await accountPage.figures.textContent()) ?? '';

    const row = accountPage.transactions.first();
    await row.click({ delay: 1000 });
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect(accountPage.figures).not.toHaveText(figures);

    await page.getByRole('alert').getByRole('button', { name: 'Undo' }).click();
    await expect(accountPage.figures).toHaveText(figures);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('reconciles an account', async () => {
    const accountsPage = await navigation.goToAccountsPage();
    await accountsPage.waitFor();

    const accountPage = await accountsPage.openNthAccount(0);
    await accountPage.waitFor();

    await accountPage.startReconciliation('200.00');
    await expect(accountPage.reconcilingBannerDifference).toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    await accountPage.createReconciliationTransaction();
    await expect(accountPage.reconcilingBannerAllReconciled).toBeVisible();
    // The new transaction needs a category: Review counts it a moment later.
    await expect(
      page
        .getByRole('navigation', { name: 'Accounts views' })
        .getByRole('link', { name: /^To review/ }),
    ).toContainText('1');
    await expect(page).toMatchThemeScreenshots();

    await expect(accountPage.transactions.first()).toContainText('+10.00');
    await accountPage.unclearFirstTransaction();
    await expect(accountPage.reconcilingBannerDifference).toBeVisible();

    await accountPage.clearFirstTransaction();
    await expect(accountPage.reconcilingBannerAllReconciled).toBeVisible();

    await accountPage.lockTransactions();
    await expect(accountPage.reconcilingBanner).not.toBeVisible();

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(accountsPage.accountList).toBeVisible();
  });
});
