import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';
import { Navigation } from './page-models/navigation';
import type { SchedulesPage } from './page-models/schedules-page';

test.describe('Schedules', () => {
  let page: Page;
  let navigation: Navigation;
  let schedulesPage: SchedulesPage;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new Navigation(page);
    configurationPage = new ConfigurationPage(page);

    await page.goto('/');
    await configurationPage.createTestFile();

    schedulesPage = await navigation.goToSchedulesPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('checks the page visuals', async () => {
    await expect(page).toMatchThemeScreenshots();
  });

  test('creates a new schedule, posts the transaction and later completes it', async () => {
    const scheduleEditModal = await schedulesPage.addNewSchedule();
    await scheduleEditModal.fill({
      payee: 'Home Depot',
      account: 'HSBC',
      amount: 25,
    });
    await scheduleEditModal.add();

    const row = schedulesPage.getSchedule('Home Depot');
    const schedule = schedulesPage.getDetails(row);
    await expect(schedule.payee).toHaveText('Home Depot');
    await expect(schedule.account).toHaveText('HSBC');
    await expect(schedule.amount).toHaveText('about −25.00');
    await expect(schedule.status).toHaveText('due today');
    await expect(page).toMatchThemeScreenshots();

    await schedulesPage.performAction(row, 'Post transaction today');
    await expect(schedule.status).toHaveText('in 31 days');
    await schedulesPage.closeMessage('Transaction posted.');
    await schedulesPage.showPaid();
    await expect(row).toHaveCount(2);
    const paid = schedulesPage.getDetails(row.filter({ hasText: 'paid' }));
    await expect(paid.amount).toHaveText('−25.00');
    await expect(page).toMatchThemeScreenshots();

    // Go to transactions page
    const accountPage = await navigation.goToAccountPage('HSBC');
    const transaction = accountPage.getNthTransaction(0);
    await expect(transaction.payee).toHaveText('Home Depot');
    await expect(transaction.category).toHaveText('Categorize');
    await expect(transaction.debit).toHaveText('−25.00');
    await expect(transaction.credit).toHaveText('');
    // Balances are worked out after the list; the picture needs both.
    await expect(accountPage.accountBalance).toHaveText('7,785.00');

    const icon = transaction.payee.getByTestId('schedule-icon');
    await icon.hover();
    await expect(page).toMatchThemeScreenshots();

    // go to rules page
    const rulesPage = await navigation.goToRulesPage();
    await rulesPage.searchFor('Home Depot');
    const rule = rulesPage.getNthRule(0);
    await expect(rule.actions).toHaveText([
      'link schedule Home Depot (2017-01-01)',
    ]);
    await expect(rule.conditions).toHaveText([
      'payee is Home Depot',
      'and account is HSBC',
      'and date is approx Every month on the 1st',
      'and amount is approx -25.00',
    ]);

    // Go back to schedules page
    await navigation.goToSchedulesPage();
    await schedulesPage.performAction(row, 'Complete');
    await expect(row).toHaveCount(0);
    await schedulesPage.closeMessage('Schedule completed.');
    await page
      .getByRole('button', { name: 'Show completed schedules (1)' })
      .click();
    await expect(page.getByTestId('completed-row')).toContainText('Home Depot');
    await expect(page).toMatchThemeScreenshots();
  });

  test('shows a scheduled split transfer in its destination account', async () => {
    await page.evaluate(async () => {
      const $send = (
        window as unknown as {
          $send: <T>(type: string, args?: unknown) => Promise<T>;
        }
      ).$send;
      const query = <T>(
        table: string,
        filterExpressions: unknown[],
        selectExpressions: string[],
      ) =>
        $send<{ data: T[] }>('query', {
          table,
          tableOptions: {},
          filterExpressions,
          selectExpressions,
          groupExpressions: [],
          orderExpressions: [],
          calculation: false,
          rawMode: false,
          withDead: false,
          validateRefs: true,
          limit: null,
          offset: null,
        });

      const {
        data: [destinationAccount],
      } = await query<{ id: string }>(
        'accounts',
        [{ name: 'Ally Savings' }],
        ['id'],
      );
      const {
        data: [destinationPayee],
      } = await query<{ id: string }>(
        'payees',
        [{ transfer_acct: destinationAccount.id }],
        ['id'],
      );
      const {
        data: [schedule],
      } = await query<{ rule: string }>(
        'schedules',
        [{ name: 'Phone bills' }],
        ['rule'],
      );
      const rule = await $send<{
        actions: unknown[];
        conditions: unknown[];
        conditionsOp: 'and' | 'or';
        id: string;
        stage: 'pre' | 'post' | null;
      }>('rule-get', { id: schedule.rule });

      await $send('rule-update', {
        ...rule,
        actions: [
          ...rule.actions,
          {
            op: 'set-split-amount',
            value: -7_000,
            options: { splitIndex: 1, method: 'fixed-amount' },
          },
          {
            op: 'set-split-amount',
            value: null,
            options: { splitIndex: 2, method: 'remainder' },
          },
          {
            op: 'set',
            field: 'payee',
            value: destinationPayee.id,
            options: { splitIndex: 2 },
          },
        ],
      });
    });

    const destinationAccountPage =
      await navigation.goToAccountPage('Ally Savings');
    const previewTransfer = destinationAccountPage.transactionTableRow.filter({
      has: page.getByTestId('schedule-icon'),
      hasText: 'Bank of America',
    });

    await expect(previewTransfer).toHaveCount(1);
    await expect(previewTransfer.getByTestId('category')).toContainText('Due');
    await expect(previewTransfer.getByTestId('debit')).toHaveText('');
    await expect(previewTransfer.getByTestId('credit')).toHaveText('+50.00');
  });

  test('creates two new schedules, posts both transactions and later completes one', async () => {
    // Adding two schedules with the same payee and account and amount, mimicking two different subscriptions
    let scheduleEditModal = await schedulesPage.addNewSchedule();
    await scheduleEditModal.fill({
      payee: 'Apple',
      account: 'HSBC',
      amount: 5,
    });
    await scheduleEditModal.add();

    scheduleEditModal = await schedulesPage.addNewSchedule();
    await scheduleEditModal.fill({
      payee: 'Apple',
      account: 'HSBC',
      amount: 5,
    });
    await scheduleEditModal.add();

    const rows = schedulesPage.getSchedule('Apple');
    await expect(rows).toHaveCount(2);
    for (const index of [0, 1]) {
      const schedule = schedulesPage.getDetails(rows.nth(index));
      await expect(schedule.account).toHaveText('HSBC');
      await expect(schedule.amount).toHaveText('about −5.00');
      await expect(schedule.status).toHaveText('due today');
    }
    await expect(page).toMatchThemeScreenshots();

    const due = rows.filter({ hasText: 'due today' });
    await schedulesPage.performAction(due.first(), 'Post transaction today');
    await expect(due).toHaveCount(1);
    await schedulesPage.closeMessage('Transaction posted.');
    await schedulesPage.performAction(due, 'Post transaction today');
    await expect(due).toHaveCount(0);
    await schedulesPage.closeMessage('Transaction posted.');
    await schedulesPage.showPaid();
    await expect(rows.filter({ hasText: 'paid' })).toHaveCount(2);
    await expect(page).toMatchThemeScreenshots();

    // Go to transactions page
    const accountPage = await navigation.goToAccountPage('HSBC');
    const transaction = accountPage.getNthTransaction(0);
    await expect(transaction.payee).toHaveText('Apple');
    await expect(transaction.category).toHaveText('Categorize');
    await expect(transaction.debit).toHaveText('−5.00');
    await expect(transaction.credit).toHaveText('');

    // Go to transactions page
    const transaction2 = accountPage.getNthTransaction(1);
    await expect(transaction2.payee).toHaveText('Apple');
    await expect(transaction2.category).toHaveText('Categorize');
    await expect(transaction2.debit).toHaveText('−5.00');
    await expect(transaction2.credit).toHaveText('');
    // Balances are worked out after the list; the picture needs both.
    await expect(accountPage.accountBalance).toHaveText('7,800.00');

    const icon = transaction.payee.getByTestId('schedule-icon');
    await icon.hover();
    await expect(page).toMatchThemeScreenshots();

    const icon2 = transaction2.payee.getByTestId('schedule-icon');
    await icon2.hover();
    await expect(page).toMatchThemeScreenshots();
  });

  test('shows the same schedules on a calendar, and remembers it', async () => {
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    const day = page.getByRole('grid').getByRole('button', {
      name: /^Today, Sunday, January 1\. Phone bills, about −120\.00, due today/,
    });
    await expect(day).toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    // Posting from the day's list shows on the day.
    const today = page.getByRole('region', { name: /^Today/ });
    await schedulesPage.performAction(
      today.getByTestId('row').filter({ hasText: 'Phone bills' }),
      'Post transaction today',
    );
    await expect(
      page.getByRole('grid').getByRole('button', {
        name: 'Today, Sunday, January 1. Phone bills, −120.00, paid',
      }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(
      page.getByRole('grid', { name: 'Payments in February 2017' }),
    ).toBeVisible();

    await navigation.goToWealthPage();
    await navigation.goToSchedulesPage();
    await expect(page.getByRole('grid')).toBeVisible();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByRole('grid')).toHaveCount(0);
  });

  test('creates a "full" list of schedules', async () => {
    // Schedules search shouldn't shrink with many schedules
    for (let i = 0; i < 10; i++) {
      const scheduleEditModal = await schedulesPage.addNewSchedule();
      await scheduleEditModal.fill({
        payee: 'Home Depot',
        account: 'HSBC',
        amount: 0,
      });
      await scheduleEditModal.add();
    }
    await expect(page).toMatchThemeScreenshots();
  });

  test('keeps the kind a person sets, and guesses only for a loan', async () => {
    const openPhoneBills = async () => {
      await schedulesPage.schedulesTableRow
        .filter({ hasText: 'Phone bills' })
        .click();
      return page.getByTestId('schedule-edit-modal');
    };

    let modal = await openPhoneBills();
    await expect(modal.getByLabel('Kind')).toHaveText('Not set');
    await modal.getByLabel('Kind').click();
    await page.getByRole('button', { name: 'Subscription' }).click();
    await modal.getByRole('button', { name: 'Save' }).click();
    await expect(modal).toHaveCount(0);

    modal = await openPhoneBills();
    await expect(modal.getByLabel('Kind')).toHaveText('Subscription');
    await modal.getByRole('button', { name: 'Cancel' }).click();

    const added = await schedulesPage.addNewSchedule();
    const form = added.locator;
    // The account, not the "Create payee" option above it.
    await added.payeeInput.pressSequentially('Mortgage');
    await page.getByRole('option', { name: 'Mortgage', exact: true }).click();
    await added.fill({ amount: 25 });
    await added.amountInput.blur();
    await expect(form.getByLabel('Kind')).toHaveText('Not set');
    await expect(form.getByText('Probably a loan payment')).toBeVisible();

    await form.getByRole('button', { name: 'Make positive' }).click();
    await expect(
      form.getByText('Read from the payee: one of your own accounts'),
    ).toBeVisible();
    await expect(form.getByLabel('Kind')).toHaveCount(0);
  });

  test('counts overdue payments in the navigation as the page does', async () => {
    const more = page
      .getByTestId('app-navigation')
      .getByRole('button', { name: /more pages/i });
    const overdue = page.getByTestId('row').filter({ hasText: 'overdue' });
    await expect(overdue).toHaveCount(1);
    await expect(more).toHaveAccessibleName(/, 1 overdue payment$/);

    await overdue.getByRole('button', { name: /^Post/ }).click();
    await expect(overdue).toHaveCount(0);
    await expect(more).toHaveAccessibleName(/More pages$/);

    await page.keyboard.press('ControlOrMeta+z');
    await expect(overdue).toHaveCount(1);
    await expect(more).toHaveAccessibleName(/, 1 overdue payment$/);
  });

  test('right clicking a schedule opens context menu', async () => {
    const scheduleEditModal = await schedulesPage.addNewSchedule();
    await scheduleEditModal.fill({
      payee: 'Home Depot',
      account: 'HSBC',
      amount: 25,
    });
    await scheduleEditModal.add();

    await schedulesPage.getSchedule('Home Depot').click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Complete' })).toBeVisible();
  });

  test('posts and skips the date a row shows, oldest first', async () => {
    await page.evaluate(async () => {
      const { $send: send } = window as unknown as {
        $send: (name: string, args?: object) => Promise<unknown>;
      };
      const account = await send('account-create', { name: 'Fixture Card' });
      await send('schedule/create', {
        schedule: { name: 'Fixture Lessons' },
        conditions: [
          { field: 'account', op: 'is', value: account },
          { field: 'amount', op: 'is', value: -2000 },
          {
            field: 'date',
            op: 'is',
            value: { frequency: 'weekly', start: '2017-01-01' },
          },
        ],
      });
    });
    const on = (day: string) =>
      schedulesPage.getSchedule('Fixture Lessons').filter({
        hasText: new RegExp(`${day}(?!\\d)`),
      });

    await schedulesPage.performAction(on('Jan 1'), 'Post transaction today');
    await expect(on('Jan 1')).toHaveCount(0);
    await schedulesPage.openMenu(on('Jan 15'));
    await expect(page.getByRole('menu')).toContainText(
      'Post or skip Jan 8 first',
    );
    await expect(page.getByRole('menu')).not.toContainText('Post transaction');
    await page.keyboard.press('Escape');

    await schedulesPage.performAction(
      on('Jan 8'),
      'Post transaction for Jan 8',
    );
    // Paid and skipped dates fold away once the page has read the change.
    await expect(on('Jan 8')).toHaveCount(0);
    await schedulesPage.performAction(on('Jan 15'), 'Skip Jan 15');
    await expect(on('Jan 15')).toHaveCount(0);
    await schedulesPage.openMenu(on('Jan 22'));
    await expect(page.getByRole('menu')).toContainText('Skip Jan 22');
    await page.keyboard.press('Escape');

    await schedulesPage.showPaid();
    await expect(on('Jan 1').filter({ hasText: 'paid' })).toHaveCount(1);
    await expect(on('Jan 8').filter({ hasText: 'paid' })).toHaveCount(1);
  });

  for (const width of [1280, 375]) {
    test(`posts no second payment from an account, ${width} wide`, async () => {
      const id = await page.evaluate(async () => {
        const { $send: send } = window as unknown as {
          $send: (name: string, args?: object) => Promise<unknown>;
        };
        const account = await send('account-create', { name: 'Fixture Card' });
        const id = await send('schedule/create', {
          schedule: { name: 'Fixture Lessons' },
          conditions: [
            { field: 'account', op: 'is', value: account },
            { field: 'amount', op: 'is', value: -2000 },
            {
              field: 'date',
              op: 'is',
              value: { frequency: 'monthly', start: '2017-01-05' },
            },
          ],
        });
        // Due January 5 and paid on the 1st.
        await send('schedule/post-transaction', { id, today: true });
        return id;
      });
      await page.setViewportSize({ width, height: 800 });
      if (width === 375) {
        await new MobileNavigation(page).goToAccountsPage();
        await page.getByRole('button', { name: /^Fixture Card/ }).click();
      } else {
        await navigation.goToAccountPage('Fixture Card');
      }
      const row = page.getByText('upcoming').first();
      if (width === 375) {
        await row.click();
        // The list behind it has the same date, as the day's heading.
        const menu = page.getByTestId('scheduled-transaction-menu-modal');
        await expect(menu.getByText('January 05, 2017')).toBeVisible();
        await menu
          .getByRole('button', { name: 'Post transaction today' })
          .click();
      } else {
        await row.click({ button: 'right' });
        await page
          .getByRole('button', { name: 'Post transaction today' })
          .click();
      }
      await expect(
        page.getByText(/^Nothing was done\. This date/),
      ).toBeVisible();
      const paid = await page.evaluate(scheduleId => {
        const { $send: send } = window as unknown as {
          $send: (name: string, args?: object) => Promise<{ data: unknown }>;
        };
        return send('query', {
          table: 'transactions',
          tableOptions: {},
          filterExpressions: [{ schedule: scheduleId }],
          selectExpressions: ['date', 'amount'],
          groupExpressions: [],
          orderExpressions: [],
          calculation: false,
          rawMode: false,
          withDead: false,
          validateRefs: true,
          limit: null,
          offset: null,
        }).then(({ data }) => data);
      }, id);
      expect(paid).toEqual([
        expect.objectContaining({ date: '2017-01-01', amount: -2000 }),
      ]);
    });
  }
});
