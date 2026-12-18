import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileAccountPage } from './page-models/mobile-account-page';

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

test.describe('Mobile Owed to me', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('marks a transaction from its page and lists it', async () => {
    const account = await addDinner(page);
    const accountPage = new MobileAccountPage(page);
    const owedButton = accountPage.filters.getByRole('button', {
      name: 'Owed to me',
    });

    await page.goto(`/accounts/${account}`);
    await accountPage.waitFor();
    await expect(owedButton).toHaveText('Owed to me0');

    await accountPage.searchByText('dinner');
    await accountPage.transactions
      .filter({ hasText: 'dinner with Sam' })
      .click();
    await page.getByRole('button', { name: 'Owed to me' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Who owes it').fill('Sam');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.getByRole('button', { name: 'Owed to me' }),
    ).toContainText('Sam owes 60.00');

    await page.goto(`/accounts/${account}`);
    await accountPage.waitFor();
    await expect(owedButton).toHaveText('Owed to me1');
    await owedButton.click();
    await expect(accountPage.transactions).toHaveCount(1);
    await expect(accountPage.transactions).toContainText('Sam owes 60.00');

    await page.goto('/owed');
    await expect(page.getByRole('group', { name: 'Sam' })).toContainText(
      'all of it',
    );
  });

  test('takes back a mark with the Undo in its message', async () => {
    const account = await addDinner(page);
    const accountPage = new MobileAccountPage(page);
    const owed = page.getByRole('button', { name: 'Owed to me' });

    await page.goto(`/accounts/${account}`);
    await accountPage.waitFor();
    await accountPage.searchByText('dinner');
    await accountPage.transactions
      .filter({ hasText: 'dinner with Sam' })
      .click();
    await owed.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Who owes it').fill('Sam');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(owed).toContainText('Sam owes 60.00');

    await page
      .getByRole('alert')
      .filter({ hasText: 'What is owed is saved.' })
      .getByRole('button', { name: 'Undo' })
      .click();
    await expect(owed).not.toContainText('Sam owes');
  });
});
