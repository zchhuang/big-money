// Needs a fresh Big Money sync server that serves this build, for example:
//   E2E_ACCOUNT_SERVER=1 E2E_START_URL=https://<host>:5106 yarn e2e accounts-auth
// The first sign-up claims the server, so start each run with an empty data
// directory. The default e2e run has no server (the app falls back to local
// mode), so this file is skipped there.
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { AccountAuthPage } from './page-models/account-auth-page';

const PASSWORD = 'correct-horse-battery';

test.describe('Accounts', () => {
  test.skip(
    !process.env.E2E_ACCOUNT_SERVER,
    'Needs a fresh Big Money account server; set E2E_ACCOUNT_SERVER and E2E_START_URL',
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

  test('the owner signs up, invites one person, and budgets stay per account', async () => {
    const budgetName = page.getByTestId('budget-name');
    const tryTheDemo = page.getByRole('button', { name: 'Try the demo' });
    const run = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const owner = `owner-${run}@example.test`;
    const friend = `friend-${run}@example.test`;
    const stranger = `stranger-${run}@example.test`;

    // The first sign-up needs no invite and claims the server.
    await auth.signUp(owner, 'too-short');
    await expect(auth.alert).toHaveText(
      'Use a password of at least 12 characters.',
    );
    // Their first budget is made and opened for them.
    await auth.signUp(owner, PASSWORD);
    await page.waitForURL('**/budget');
    await expect(budgetName).toHaveText('My budget');

    const { code: invite, link } = await auth.createInvite();

    // Inviting closed the auto-opened budget, so the list shows, with no demo
    // or import; the owner makes a second budget there.
    await expect(page.getByText('My budget')).toBeVisible();
    await expect(tryTheDemo).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Import file' })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: 'Create new file' }).click();
    await page.waitForURL('**/budget');
    await expect(budgetName).toHaveText('My Finances');

    await auth.logOut();
    await auth.logIn(owner, 'not-the-password');
    await expect(auth.alert).toHaveText(
      'That email and password do not match an account.',
    );

    // Sign-up is closed to anyone without an invite.
    await auth.signUp(stranger, PASSWORD);
    await expect(auth.alert).toHaveText(
      'Enter the invite code you were given.',
    );
    await auth.signUp(stranger, PASSWORD, 'not-a-real-invite');
    await expect(auth.alert).toHaveText(
      'That invite code does not work. It may be used up or expired; ask for a new one.',
    );

    // The link fills in the code and drops it from the address bar.
    await page.goto(link);
    await expect(auth.invite).toHaveValue(invite);
    await expect(page).not.toHaveURL(/invite=/);

    // The invited account gets a budget of its own on the same device, and
    // sees none of the owner's.
    await auth.signUp(friend, PASSWORD, invite);
    await page.waitForURL('**/budget');
    await expect(budgetName).toHaveText('My budget');
    // A budget closed after a reload stays closed.
    await page.reload();
    await expect(budgetName).toHaveText('My budget');
    await auth.switchFile();
    await expect(page.getByText('My budget')).toBeVisible();
    await expect(page.getByText('My Finances')).toHaveCount(0);
    // Only the owner can invite.
    await page
      .getByRole('button', { name: /^Server (online|offline)$/ })
      .click();
    await expect(
      page.getByRole('button', { name: 'Invite someone' }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The invite worked once.
    await auth.logOut();
    await auth.signUp(stranger, PASSWORD, invite);
    await expect(auth.alert).toHaveText(
      'That invite code does not work. It may be used up or expired; ask for a new one.',
    );

    // With two budgets, the owner chooses from the list.
    await page.getByRole('link', { name: 'Log in' }).click();
    await auth.logIn(owner, PASSWORD);
    await expect(page.getByText('My Finances')).toBeVisible();
    await expect(page.getByText('My Finances')).toHaveCount(1);
    await expect(page.getByText('My budget')).toHaveCount(1);
    await expect(tryTheDemo).toHaveCount(0);
  });
});
