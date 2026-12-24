import type { Page } from '@playwright/test';

import { dragAbove } from './drag';
import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import type { PortfolioPage } from './page-models/portfolio-page';

// The portfolio project's server has the financial store on, and
// `/dev/demo?portfolio=1` loads an invented investor. The last prices are
// from 2026-12-10, so the accounts read as out of date on any later day, and
// the screenshots stay the same.
test.describe('Portfolio', () => {
  let page: Page;
  let portfolioPage: PortfolioPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await new ConfigurationPage(page).createPortfolioTestFile();
    portfolioPage = await new Navigation(page).goToPortfolioPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('shows what the portfolio is worth, each account and every holding', async () => {
    await expect(portfolioPage.cell('Portfolio value')).toContainText(
      '197,879.76',
    );
    await expect(portfolioPage.cell('Day change, Dec 10')).toContainText(
      '3 not priced yet',
    );
    await expect(portfolioPage.cell('Unrealized gain')).toContainText(
      '2 costs unknown',
    );
    await expect(portfolioPage.account('401(k)')).toContainText(
      '! 212.40 short of the broker',
    );
    // One fund at two brokers is one row.
    await expect(portfolioPage.holding('HTMX')).toHaveCount(1);
    await expect(portfolioPage.holding('HTMX')).toContainText(
      'Brokerage, Roth IRA',
    );
    await expect(portfolioPage.holding('KSTL')).toContainText('unknown');
    await expect(portfolioPage.holding('BRKW')).toContainText('calc.');

    await expect(page).toMatchThemeScreenshots();
  });

  test('draws the latest session of everything held', async () => {
    const range = page.getByRole('group', { name: 'Chart range' });
    await range.getByRole('button', { name: '1D' }).click();
    await expect(
      page.getByRole('group', { name: 'Change over the day' }),
    ).toContainText('since the close before Thu, Dec 10');
    await expect(
      page.getByText('This is the session of Thu, Dec 10.'),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();
  });

  test('filters the holdings to one account, and groups them', async () => {
    const { holdings } = portfolioPage;
    await holdings.getByRole('button', { name: 'All accounts' }).click();
    await page.getByRole('button', { name: 'Roth IRA', exact: true }).click();
    await expect(holdings.getByRole('status')).toHaveText('4 of 15 holdings');
    await holdings.getByRole('button', { name: 'By type' }).click();
    await expect(holdings.getByRole('row', { name: /^ETFs/ })).toBeVisible();

    await expect(holdings).toMatchThemeScreenshots();
  });

  test('keeps the order holdings and accounts are dragged into', async () => {
    const { holdings, accounts } = portfolioPage;
    const firstHolding = holdings.getByRole('row').nth(1);
    await expect(firstHolding).toContainText('HTMX');
    await dragAbove(
      page,
      holdings.getByRole('button', { name: /^Move MT50/ }),
      firstHolding,
    );
    await expect(firstHolding).toContainText('MT50');
    await expect(
      holdings.getByRole('button', { name: 'My order' }),
    ).toHaveAttribute('aria-pressed', 'true');

    const firstAccount = accounts.getByRole('listitem').first();
    await dragAbove(
      page,
      accounts.getByRole('button', { name: /^Move Roth IRA/ }),
      firstAccount,
    );
    await expect(firstAccount).toHaveAttribute('aria-label', 'Roth IRA');

    await page.reload();
    await expect(firstHolding).toContainText('MT50');
    await expect(firstAccount).toHaveAttribute('aria-label', 'Roth IRA');
  });

  test('opens an account, and the next one from its tabs', async () => {
    await portfolioPage.accounts
      .getByRole('link', { name: 'Brokerage' })
      .click();
    const addsUp = page.getByRole('region', { name: 'Does it add up?' });
    await expect(addsUp).toContainText('Adds up');
    await expect(
      page.getByRole('row', { name: 'Dec 9 Buy FERN' }),
    ).toContainText('−521.50');
    await expect(page).toMatchThemeScreenshots();

    await page
      .getByRole('navigation', { name: 'Investment accounts' })
      .getByRole('link', { name: '401(k)' })
      .click();
    await expect(addsUp).toContainText('Short of the broker');
    await expect(page).toHaveURL(/\/portfolio\/accounts\/[\w-]+$/);

    await page
      .getByRole('navigation', { name: 'Up' })
      .getByRole('link', { name: 'Portfolio' })
      .click();
    await portfolioPage.waitFor();
  });

  test('opens a holding, and from there an account that has it', async () => {
    await portfolioPage.holdings
      .getByRole('link', { name: 'HTMX', exact: true })
      .click();
    const where = page.getByRole('region', { name: 'Where you hold it' });
    await expect(where).toContainText('57,602.64');
    // Seven purchases at two brokers, and their total.
    await expect(
      page.getByRole('region', { name: 'Tax lots' }).getByRole('row'),
    ).toHaveCount(9);
    // Market data has drawn the price, and the value back to the trades.
    await expect(
      page.getByRole('group', { name: 'Change over the range' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Value over time' }),
    ).toContainText('times the market close');
    await expect(page).toMatchThemeScreenshots();

    await where.getByRole('link', { name: 'Roth IRA' }).click();
    await expect(
      page.getByRole('region', { name: 'Does it add up?' }),
    ).toBeVisible();

    // A holding whose broker sends no cost, and no lots.
    await page
      .getByRole('navigation', { name: 'Up' })
      .getByRole('link', { name: 'Portfolio' })
      .click();
    await portfolioPage.holdings
      .getByRole('link', { name: 'KSTL', exact: true })
      .click();
    await expect(
      page.getByRole('group', { name: 'Unrealized gain' }),
    ).toContainText('unknown');
    await expect(page.getByRole('region', { name: 'Tax lots' })).toContainText(
      'Dates not reported',
    );

    // No cost from the broker, but its trades explain every share.
    await page
      .getByRole('navigation', { name: 'Up' })
      .getByRole('link', { name: 'Portfolio' })
      .click();
    await portfolioPage.holdings
      .getByRole('link', { name: 'BRKW', exact: true })
      .click();
    await expect(page.getByRole('group', { name: 'Total cost' })).toContainText(
      'calculated from your trades',
    );
    // Market data has drawn the price, and the value back to the trades.
    await expect(
      page.getByRole('group', { name: 'Change over the range' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Value over time' }),
    ).toContainText('times the market close');
    await expect(page).toMatchThemeScreenshots();

    // Its trades explain 60 of its 210 shares.
    await page
      .getByRole('navigation', { name: 'Up' })
      .getByRole('link', { name: 'Portfolio' })
      .click();
    await portfolioPage.holdings
      .getByRole('link', { name: 'NWIX', exact: true })
      .click();
    await expect(page.getByRole('group', { name: 'Total cost' })).toContainText(
      'for 60 of 210 shares',
    );
  });

  test('looks up a ticker it does not hold, and draws its last session', async () => {
    const search = page.getByRole('searchbox', {
      name: 'Look up a stock, ETF or fund',
    });
    // A ticker held is marked, by its ticker and kind.
    await search.fill('harbor');
    const found = page.getByRole('list', { name: 'Securities found' });
    await expect(found.getByRole('link', { name: /^HTMX/ })).toContainText(
      'Held',
    );
    await expect(found.getByRole('link', { name: /^HDVX/ })).not.toContainText(
      'Held',
    );

    await search.fill('lumen');
    await found.getByRole('link', { name: /^LMNG/ }).click();
    await page.waitForURL('**/portfolio/securities/LMNG');
    await expect(page.getByText("You don't hold this.")).toBeVisible();
    await expect(page.getByRole('group', { name: 'Price now' })).toContainText(
      'Close of Dec 10, 2026',
    );
    const price = page.getByRole('region', { name: 'Price', exact: true });
    await expect(
      price.getByRole('group', { name: 'Change over the range' }),
    ).toContainText('Price change');
    await expect(
      page.getByRole('region', { name: 'Key figures' }),
    ).toContainText('Lowest and highest close');
    await expect(page).toMatchThemeScreenshots();

    // The demo's last session, in five-minute bars.
    await price.getByRole('button', { name: '1D' }).click();
    await expect(price).toContainText(
      'The market is closed. This is the session of Thu, Dec 10.',
    );
    await expect(price).toMatchThemeScreenshots();

    // A held ticker's page leads to the holding.
    await page.goto('/portfolio/securities/HTMX');
    await page.getByRole('link', { name: 'Open your holding' }).click();
    await expect(
      page.getByRole('region', { name: 'Where you hold it' }),
    ).toContainText('57,602.64');
  });

  test('goes to what net worth is made of', async () => {
    await portfolioPage.accounts
      .getByRole('link', { name: "What it's made of" })
      .click();
    await page.waitForURL('**/wealth/made-of');
    await expect(
      page.getByRole('link', { name: "What it's made of" }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('Wealth says it leaves the brokerage out until it is in the budget', async () => {
    await new Navigation(page).goToWealthPage();
    await expect(page.getByRole('note')).toContainText(
      'Not counting 3 connected accounts that are not in this budget.',
    );
  });

  test('fits the top bar at 1280 wide, with Portfolio marked as here', async () => {
    const bar = page.getByRole('navigation', { name: 'Main navigation' });
    const links = bar.getByRole('link');
    const portfolio = bar.getByRole('link', { name: 'Portfolio' });
    await expect(portfolio).toHaveAttribute('aria-current', 'page');

    // Every item on one line, none clipped by the window.
    const boxes = await Promise.all(
      (await links.all()).map(link => link.boundingBox()),
    );
    const tops = new Set(boxes.map(box => Math.round(box?.y ?? -1)));
    expect(tops.size).toBe(1);
    for (const box of boxes) {
      expect(box && box.x + box.width).toBeLessThanOrEqual(1280);
    }
  });
});
