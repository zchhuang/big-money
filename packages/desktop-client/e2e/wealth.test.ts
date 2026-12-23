import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import type { WealthPage } from './page-models/wealth-page';

test.describe('Wealth', () => {
  let page: Page;
  let wealthPage: WealthPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    wealthPage = await new Navigation(page).goToWealthPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('is where a budget opens, with every account on the balance sheet', async () => {
    await page.goto('/');
    await page.waitForURL('**/wealth');
    await wealthPage.waitFor();

    await expect(
      wealthPage.side('Assets').getByRole('link', { name: 'House Asset' }),
    ).toBeVisible();
    await expect(
      wealthPage.side('Liabilities').getByRole('link', { name: 'Mortgage' }),
    ).toBeVisible();
    await expect(page).toMatchThemeScreenshots();
  });

  test('keeps a house under Property at the value the owner gives it', async () => {
    const assets = wealthPage.side('Assets');
    const house = wealthPage.row('House Asset');
    await expect(wealthPage.row('Property')).toBeVisible();
    await expect(assets.getByRole('rowheader', { name: /^Other/ })).toHaveCount(
      0,
    );

    await house
      .getByRole('button', { name: 'Update the value of House Asset' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Worth about').fill('500000');
    await dialog.getByLabel('You paid').fill('400000');
    await dialog.getByLabel('Bought on').fill('2014-06-14');
    await expect(dialog).toContainText('+100,000.00 (+25%)');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(house).toContainText('500,000.00');
    await expect(wealthPage.row('Property')).toContainText('500,000.00');

    // It opens again at the new value, with what was paid.
    await house
      .getByRole('button', { name: 'Update the value of House Asset' })
      .click();
    await expect(dialog.getByLabel('Worth about')).toHaveValue('500,000.00');
    await expect(dialog.getByLabel('You paid')).toHaveValue('400,000.00');
    await expect(dialog.getByLabel('Bought on')).toHaveValue('2014-06-14');
  });

  test('puts the balance sheet beside the chart on a wide window', async () => {
    await page.setViewportSize({ width: 2560, height: 1000 });
    const left = async (locator: Locator) => (await locator.boundingBox())!.x;
    const assets = wealthPage.side('Assets');
    const liabilities = wealthPage.side('Liabilities');
    const chart = page.getByRole('group', { name: /^Net worth since/ });

    await expect(async () => {
      expect(await left(assets)).toBeGreaterThan(await left(chart));
      expect(await left(liabilities)).toBeGreaterThan(await left(assets));
    }).toPass();
    await expect(page).toMatchThemeScreenshots();
  });

  test('measures the change over the range chosen', async () => {
    const range = (name: string) =>
      wealthPage.ranges.getByRole('button', { name, exact: true });
    await expect(range('1Y')).toHaveAttribute('aria-pressed', 'true');
    // The demo budget is younger than a year, so it says from when.
    await expect(page.getByText(/^since [A-Z][a-z]{2} \d/)).toBeVisible();
    await range('3M').click();
    await expect(page.getByText('past 3 months')).toBeVisible();
    await expect(page.getByText(/^since /)).toHaveCount(0);
  });

  test('steps through the chart with the arrow keys', async () => {
    const chart = page.getByRole('group', { name: /^Net worth since/ });
    // By keyboard alone: the chart is the next stop after its ranges, and
    // shows that it is.
    await expect(chart.getByRole('application')).toBeVisible();
    await wealthPage.ranges.getByRole('button').last().focus();
    await page.keyboard.press('Tab');
    await expect(chart.getByRole('application')).toBeFocused();
    await expect(chart.getByRole('application')).toHaveCSS(
      'outline-style',
      'solid',
    );
    // Past the axis's own labels, one day or week at a time.
    const seen = new Set<string>();
    for (let step = 1; step <= 10; step++) {
      await page.keyboard.press('ArrowRight');
      await expect(async () => {
        seen.add(await chart.getByRole('status').innerText());
        expect(seen.size).toBeGreaterThanOrEqual(step);
      }).toPass({ timeout: 2000 });
    }
  });

  test('guesses investments by name, until a group is chosen', async () => {
    await expect(wealthPage.row('Investments')).toBeVisible();
    for (const name of ['Vanguard 401k', 'Roth IRA']) {
      await page
        .getByRole('button', {
          name: `Entered by hand. Change the group of ${name}`,
        })
        .click();
      await page.getByRole('button', { name: 'Cash', exact: true }).click();
    }
    await expect(wealthPage.row('Investments')).toHaveCount(0);

    await page.reload();
    await wealthPage.waitFor();
    await expect(wealthPage.row('Cash')).toBeVisible();
    await expect(wealthPage.row('Investments')).toHaveCount(0);
  });

  test('explains what moved it, month by month', async () => {
    await page.getByRole('link', { name: 'What moved it' }).click();
    await page.waitForURL('**/wealth/moved');
    await expect(page.getByRole('img', { name: /^From / })).toBeVisible();
    const table = page.getByRole('table', { name: 'Changes by account' });
    const netWorth = table.getByRole('row', { name: /^Net worth/ });
    const endOf = () => netWorth.getByRole('cell').last().innerText();
    const startOf = () => netWorth.getByRole('cell').first().innerText();
    await expect(
      page.getByRole('region', { name: 'Largest changes' }),
    ).toContainText('Online store');
    await expect(page).toMatchThemeScreenshots();

    // One month starts where the one before it ended.
    const start = await startOf();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page.getByTestId('over-time-month')).toHaveText(
      'December 2016',
    );
    expect(await endOf()).toBe(start);
  });

  test('keeps a week in view from tab to tab', async () => {
    const over = page.getByRole('group', { name: 'Changes over' });
    await over.getByRole('button', { name: 'Week' }).click();
    await expect(wealthPage.side('Assets')).toContainText('past 7 days');

    await page.getByRole('link', { name: 'What moved it' }).click();
    const days = page.getByTestId('days-shown');
    await expect(days).toHaveText('Dec 26 – Jan 1');
    const netWorth = page
      .getByRole('table', { name: 'Changes by account' })
      .getByRole('row', { name: /^Net worth/ });
    const start = await netWorth.getByRole('cell').first().innerText();
    await page.getByRole('button', { name: 'Previous week' }).click();
    await expect(days).toHaveText('Dec 19 – Dec 25');
    // One week starts where the one before it ended.
    expect(await netWorth.getByRole('cell').last().innerText()).toBe(start);
  });

  test('counts a split mortgage payment at what it cost', async () => {
    await page.evaluate(async () => {
      const { $send } = window as unknown as {
        $send: <T>(name: string, args?: unknown) => Promise<T>;
      };
      const accounts =
        await $send<Array<{ id: string; name: string }>>('accounts-get');
      const payees =
        await $send<Array<{ id: string; transfer_acct?: string }>>(
          'payees-get',
        );
      const idOf = (name: string) =>
        accounts.find(account => account.name === name)?.id;
      const part = {
        account: idOf('Ally Savings'),
        date: '2017-01-01',
        is_child: true,
        parent_id: 'split',
      };
      await $send('transactions-batch-update', {
        added: [
          {
            id: 'split',
            account: part.account,
            date: part.date,
            amount: -2_000_000,
            notes: 'Split mortgage payment',
            is_parent: true,
          },
          {
            ...part,
            id: 'split/principal',
            amount: -1_500_000,
            payee: payees.find(
              ({ transfer_acct }) => transfer_acct === idOf('Mortgage'),
            )?.id,
          },
          { ...part, id: 'split/interest', amount: -500_000 },
        ],
      });
    });
    await page.reload();
    await wealthPage.waitFor();
    for (const title of ['Recent changes', 'Largest changes']) {
      if (title === 'Largest changes') {
        await page.getByRole('link', { name: 'What moved it' }).click();
      }
      const panel = page.getByRole('region', { name: title });
      await expect(panel).toContainText('Split mortgage payment');
      await expect(panel).toContainText('−5,000.00');
      await expect(panel).not.toContainText('20,000.00');
      await expect(panel).not.toContainText('15,000.00');
    }
  });

  test('shows what it is made of, with each month on its bar', async () => {
    await page.getByRole('link', { name: "What it's made of" }).click();
    await page.waitForURL('**/wealth/made-of');
    const chart = page.getByRole('img', {
      name: 'Net worth by type of account, month by month',
    });
    await expect(chart).toBeVisible();
    await expect(
      page
        .getByRole('table', { name: 'Balances by month' })
        .getByRole('row', { name: /^Net worth/ }),
    ).toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    const box = await chart.boundingBox();
    if (!box) throw new Error('The chart has no size');
    await page.mouse.move(box.x + box.width - 80, box.y + box.height / 2);
    const figures = page.getByTestId('month-figures');
    await expect(figures).toContainText('so far');
    await expect(figures).toContainText('Net worth');
  });
});
