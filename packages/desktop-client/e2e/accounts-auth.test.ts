// Needs a running Big Money sync server that serves this build, for example:
//   E2E_ACCOUNT_SERVER=1 E2E_START_URL=https://<host>:5106 yarn e2e accounts-auth
// The default e2e run has no server (the app falls back to local mode), so
// this file is skipped there.
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { AccountAuthPage } from './page-models/account-auth-page';

const PASSWORD = 'correct-horse-battery';

test.describe('Accounts', () => {
  test.skip(
    !process.env.E2E_ACCOUNT_SERVER,
    'Needs a Big Money account server; set E2E_ACCOUNT_SERVER and E2E_START_URL',
  );

  let page: Page;
  let auth: AccountAuthPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    auth = new AccountAuthPage(page);
    // One page load per test: the server allows 500 requests a minute.
    await page.goto('/');
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('signs up, logs out and in, and keeps budgets per account', async () => {
    // Unique per run: the server's accounts outlive the test.
    const run = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const alpha = `alpha-${run}@example.test`;
    const beta = `beta-${run}@example.test`;

    await auth.signUp(alpha, 'too-short');
    await expect(auth.alert).toHaveText(
      'Use a password of at least 12 characters.',
    );

    await auth.signUp(alpha, PASSWORD);
    await page.getByRole('button', { name: 'Start budgeting' }).click();
    await page.waitForURL('**/budget');

    await auth.logOut();
    await auth.logIn(alpha, 'not-the-password');
    await expect(auth.alert).toHaveText(
      'That email and password do not match an account.',
    );

    // A second account on the same device starts empty.
    await auth.signUp(beta, PASSWORD);
    await expect(
      page.getByRole('button', { name: 'Start budgeting' }),
    ).toBeVisible();
    await expect(page.getByText('My Finances')).toHaveCount(0);

    await auth.logOut();
    await auth.logIn(alpha, PASSWORD);
    await expect(page.getByText('My Finances')).toBeVisible();
    await expect(page.getByText('My Finances')).toHaveCount(1);
  });

  test('refuses a second account with the same email', async () => {
    const email = `dup-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
    await auth.signUp(email, PASSWORD);
    await page.getByRole('button', { name: 'Start budgeting' }).waitFor();
    await auth.logOut();

    await auth.signUp(email.toUpperCase(), PASSWORD);
    await expect(auth.alert).toHaveText(
      'An account with that email already exists. Log in instead.',
    );
  });
});
