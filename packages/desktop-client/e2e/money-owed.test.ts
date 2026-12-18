import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { AccountPage } from './page-models/account-page';
import { ConfigurationPage } from './page-models/configuration-page';

/** Adds a 60.00 dinner to HSBC and returns the account's ID. */
async function addDinner(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: (name: string, args?: unknown) => Promise<never>;
    };
    type Named = { id: string; name: string };
    const accounts: Named[] = await send('accounts-get');
    const hsbc = accounts.find(({ name }) => name === 'HSBC')!.id;
    await send('transactions-batch-update', {
      added: [
        {
          id: crypto.randomUUID(),
          account: hsbc,
          date: '2016-12-20',
          amount: -6000,
          notes: 'dinner with Sam',
        },
      ],
    });
    return hsbc;
  });
}

test.describe('Owed to me', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('marks a transaction, filters by it, and records the repayment', async () => {
    const account = await addDinner(page);
    const accountPage = new AccountPage(page);
    const rows = accountPage.transactionTableRow;
    const owedButton = page
      .getByTestId('filter-bar')
      .getByRole('button', { name: 'Owed to me' });
    const dinner = rows.filter({ hasText: 'dinner with Sam' });

    await page.goto(`/accounts/${account}`);
    await expect(owedButton).toHaveText('Owed to me0');

    await dinner.click({ button: 'right' });
    await page
      .getByRole('menu')
      .getByRole('button', { name: 'Owed to me…' })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Only for your tracking');
    await dialog.getByLabel('Who owes it').fill('Sam');
    await dialog.getByRole('button', { name: 'Half' }).click();
    await expect(dialog.getByLabel('Paid back by')).toHaveValue('Venmo');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    await expect(dinner).toContainText('Sam owes 30.00');
    await expect(owedButton).toHaveText('Owed to me1');
    await owedButton.click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('dinner with Sam');
    // The balance is the account's own: marking changes no money.
    await owedButton.click();

    await page.goto('/owed');
    const sam = page.getByRole('group', { name: 'Sam' });
    await expect(page.getByText('Still owed to you')).toBeVisible();
    await expect(sam).toContainText('30.00');
    await expect(sam).toContainText('their share of 60.00');
    await sam.getByRole('button', { name: /^Paid back/ }).click();
    await expect(page.getByText('Nobody owes you anything')).toBeVisible();
    // The message's Undo brings it back
    await page
      .getByRole('alert')
      .filter({ hasText: 'Marked as paid back.' })
      .getByRole('button', { name: 'Undo' })
      .click();
    await expect(sam).toContainText('30.00');
    await sam.getByRole('button', { name: /^Paid back/ }).click();
    await expect(page.getByText('Nobody owes you anything')).toBeVisible();
    await page.getByRole('button', { name: 'Paid back (1)' }).click();
    await expect(page.getByTestId('money-owed-row')).toContainText('paid back');

    await page.goto(`/accounts/${account}`);
    await expect(dinner).toContainText('Sam paid back');
    await expect(owedButton).toHaveText('Owed to me0');
  });
});
