import type { Browser, Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';
import { Navigation } from './page-models/navigation';

// The trade log belongs to the run's one owner, whom every portfolio test
// signs in as, so these run one at a time and start from an empty log. They
// use tickers the other portfolio tests' screenshots do not open (ALDR,
// DMNT, KSTL), whose pages would otherwise show these orders. Times are
// New York's, so the screenshots do not move with the machine's zone; an
// order placed on 2026-12-10 for the day is long past its session.
test.describe.configure({ mode: 'serial' });

async function removeEveryOrder(page: Page) {
  await page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: (name: string, args?: unknown) => Promise<never>;
    };
    const log: { data?: { id: string }[] } = await send('trade-orders-get');
    for (const { id } of log.data ?? []) {
      await send('trade-order-remove', { id });
    }
  });
}

// The default account is the first in the portfolio's own order, which the
// portfolio tests move: choose one.
async function chooseAccount(page: Page, form: Locator, name: string) {
  await form.getByRole('button', { name: 'Account', exact: true }).click();
  await page.locator('[data-popover]').getByText(name, { exact: true }).click();
}

async function openPage(browser: Browser, width: number) {
  const page = await browser.newPage({ timezoneId: 'America/New_York' });
  await page.setViewportSize({ width, height: width < 600 ? 812 : 800 });
  await page.goto('/');
  await new ConfigurationPage(page).createPortfolioTestFile();
  await removeEveryOrder(page);
  return page;
}

test.describe('Trade log', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await openPage(browser, 1280);
  });

  test.afterEach(async () => {
    await removeEveryOrder(page);
    await page?.close();
  });

  test('logs orders placed at the broker, and changes one', async () => {
    const portfolio = await new Navigation(page).goToPortfolioPage();
    await expect(portfolio.holdings).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Portfolio pages' })
      .getByRole('link', { name: 'Orders' })
      .click();
    await page.waitForURL('**/portfolio/orders');
    await expect(page.getByText(/Log the orders you place/)).toBeVisible();

    await page.getByRole('button', { name: 'Plan an order' }).click();
    let form = page.getByRole('form', { name: 'Plan an order' });
    await chooseAccount(page, form, 'Brokerage');
    await form.getByRole('textbox', { name: 'Ticker' }).fill('ALDR');
    await form.getByRole('textbox', { name: 'Shares' }).fill('10');
    await form.getByRole('button', { name: 'Limit', exact: true }).click();
    await form.getByRole('textbox', { name: 'Limit price' }).fill('190');
    await form.getByRole('button', { name: 'Placed' }).click();
    await form.getByLabel('Placed at').fill('2026-12-10T10:15');
    await form.getByRole('textbox', { name: 'Order number' }).fill('c12abcd');
    await form
      .getByRole('textbox', { name: 'Rationale' })
      .fill('Add on the pullback to the 50-day.');
    await form.getByRole('button', { name: 'Log the order' }).click();
    await expect(form).toBeHidden();

    await page.getByRole('button', { name: 'Plan an order' }).click();
    form = page.getByRole('form', { name: 'Plan an order' });
    await chooseAccount(page, form, 'Brokerage');
    await form.getByRole('textbox', { name: 'Ticker' }).fill('DMNT');
    await form.getByRole('button', { name: 'Sell', exact: true }).click();
    await form.getByRole('button', { name: 'Dollars' }).click();
    await form.getByRole('textbox', { name: 'Dollar amount' }).fill('1500');
    await form.getByRole('button', { name: 'Stop limit' }).click();
    await form.getByRole('textbox', { name: 'Stop price' }).fill('240');
    await form.getByRole('textbox', { name: 'Limit price' }).fill('238.50');
    await form.getByRole('button', { name: 'Good till cancelled' }).click();
    await form
      .getByRole('textbox', { name: 'Rationale' })
      .fill('Trim if it breaks support.');
    await form.getByRole('button', { name: 'Log the order' }).click();
    await expect(form).toBeHidden();

    const table = page.getByRole('table', { name: 'Orders' });
    const aldr = table.getByRole('row', { name: 'Buy ALDR' });
    await expect(aldr).toContainText('Dec 10, 10:15 AM');
    await expect(aldr).toContainText('Limit 190.00');
    await expect(aldr).toContainText('Placed · likely expired');
    await expect(aldr).toContainText('C12ABCD');
    await expect(aldr).toContainText('Brokerage');
    const dmnt = table.getByRole('row', { name: 'Sell DMNT' });
    await expect(dmnt).toContainText('$1,500.00');
    await expect(dmnt).toContainText('Stop 240.00 · limit 238.50');
    await expect(dmnt).toContainText('Planned');
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();

    // Cancelled at the broker: it leaves the open orders.
    await aldr.getByRole('button', { name: 'Edit Buy ALDR' }).click();
    form = page.getByRole('form', { name: 'Edit the ALDR order' });
    await form
      .getByRole('group', { name: 'Status' })
      .getByRole('button', { name: 'Cancelled' })
      .click();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toBeHidden();
    await expect(table.getByRole('row', { name: 'Buy ALDR' })).toBeHidden();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(table.getByRole('row', { name: 'Buy ALDR' })).toContainText(
      'Cancelled',
    );

    // Kept on the server: there after a reload.
    await page.reload();
    await expect(
      page
        .getByRole('table', { name: 'Orders' })
        .getByRole('row', { name: 'Sell DMNT' }),
    ).toContainText('Trim if it breaks support.');
  });

  test("plans an order from a security's page, and lists it there", async () => {
    await page.goto('/portfolio/securities/KSTL');
    await page.getByRole('button', { name: 'Plan an order for KSTL' }).click();
    await page.waitForURL('**/portfolio/orders?plan=KSTL**');
    const form = page.getByRole('form', { name: 'Plan an order' });
    await expect(form.getByRole('textbox', { name: 'Ticker' })).toHaveValue(
      'KSTL',
    );
    await form.getByRole('textbox', { name: 'Shares' }).fill('5');
    await form.getByRole('button', { name: 'Log the order' }).click();
    await expect(form).toBeHidden();

    await page.goto('/portfolio/securities/KSTL');
    const orders = page.getByRole('region', { name: 'Your KSTL orders' });
    await expect(orders.getByRole('row', { name: 'Buy KSTL' })).toContainText(
      '5 shares',
    );
  });
});

test.describe('Mobile trade log', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await openPage(browser, 375);
  });

  test.afterEach(async () => {
    await removeEveryOrder(page);
    await page?.close();
  });

  test('shows two lines an order', async () => {
    const portfolio = await new MobileNavigation(page).goToPortfolioPage();
    await expect(portfolio.holdings).toBeVisible();
    await page.getByRole('link', { name: 'Orders' }).click();
    await page.waitForURL('**/portfolio/orders');
    await page.getByRole('button', { name: 'Plan an order' }).click();
    const form = page.getByRole('form', { name: 'Plan an order' });
    await chooseAccount(page, form, 'Brokerage');
    await form.getByRole('textbox', { name: 'Ticker' }).fill('ALDR');
    await form.getByRole('textbox', { name: 'Shares' }).fill('2.5');
    await form.getByRole('button', { name: 'Trailing stop' }).click();
    await form.getByRole('textbox', { name: 'Trail' }).fill('5');
    await form.getByRole('button', { name: 'Log the order' }).click();
    await expect(form).toBeHidden();

    const list = page.getByRole('list', { name: 'Orders' });
    await expect(
      list.getByRole('listitem', { name: 'Buy ALDR' }),
    ).toContainText('Trailing stop 5%');
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();
  });
});
