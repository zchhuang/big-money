import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';
import { Navigation } from './page-models/navigation';

// Watchlists belong to the run's one owner, whom every portfolio test signs
// in as, so these run one at a time and start from no lists. They use
// tickers the portfolio tests' screenshots do not open (HDVX, CGRX, FERN),
// whose star would otherwise change under them. Prices are the demo's
// invented closes of 2026-12-10.
test.describe.configure({ mode: 'serial' });

async function removeEveryWatchlist(page: Page) {
  await page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: (name: string, args?: unknown) => Promise<never>;
    };
    const lists: { data?: { id: string }[] } = await send('watchlists-get');
    for (const { id } of lists.data ?? []) {
      await send('watchlist-remove', { id });
    }
  });
}

async function addTicker(
  page: Page,
  list: string,
  words: string,
  symbol: string,
) {
  await page
    .getByRole('searchbox', { name: `Add a ticker to ${list}` })
    .fill(words);
  await page.getByRole('button', { name: `Add ${symbol}` }).click();
}

test.describe('Watchlists', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await new ConfigurationPage(page).createPortfolioTestFile();
    await removeEveryWatchlist(page);
  });

  test.afterEach(async () => {
    await removeEveryWatchlist(page);
    await page?.close();
  });

  test('keeps a list of tickers with a target and a note', async () => {
    const portfolio = await new Navigation(page).goToPortfolioPage();
    await expect(portfolio.holdings).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Portfolio pages' })
      .getByRole('link', { name: 'Watchlists' })
      .click();
    await page.waitForURL('**/portfolio/watchlists');

    const name = page.getByRole('textbox', { name: 'List name' });
    await name.fill('Ideas');
    await page.getByRole('button', { name: 'Make a list' }).click();
    await expect(page.getByText(/Nothing on this list yet/)).toBeVisible();

    await addTicker(page, 'Ideas', 'harbor', 'HDVX');
    await addTicker(page, 'Ideas', 'calder', 'CGRX');
    await addTicker(page, 'Ideas', 'fern', 'FERN');
    const table = page.getByRole('table', { name: 'Ideas' });
    await expect(table.getByRole('row')).toHaveCount(4);

    await table.getByRole('button', { name: 'Edit HDVX' }).click();
    const editor = page.getByRole('group', { name: 'Edit HDVX' });
    await editor
      .getByRole('textbox', { name: 'Note or thesis' })
      .fill('Steady payer; add below the target.');
    await editor.getByRole('button', { name: 'Falls to' }).click();
    await editor.getByRole('textbox', { name: 'Target price' }).fill('40');
    await editor.getByRole('button', { name: 'Save' }).click();

    const hdvx = table.getByRole('row', { name: 'HDVX' });
    await expect(hdvx).toContainText('Falls to 40.00');
    await expect(hdvx).toContainText('to go');
    await expect(hdvx).toContainText('Steady payer');
    // FERN is held: worked out from the holdings, by ticker and kind.
    await expect(
      table.getByRole('row', { name: 'FERN' }).getByRole('link', {
        name: 'Held',
      }),
    ).toBeVisible();
    await expect(page).toMatchThemeScreenshots();

    // A heading sorts the list; a second click turns it around.
    await table.getByRole('button', { name: 'Ticker' }).click();
    await expect(table.getByRole('rowheader').first()).toContainText('CGRX');

    // Kept on the server: there after a reload.
    await page.reload();
    await expect(
      page.getByRole('table', { name: 'Ideas' }).getByRole('row', {
        name: 'HDVX',
      }),
    ).toContainText('Steady payer');
  });

  test('stars a ticker from its page, and opens the list from there', async () => {
    await page.goto('/portfolio/securities/CGRX');
    await page.getByRole('button', { name: 'Add to a watchlist' }).click();
    await page.getByRole('button', { name: 'New list…' }).click();
    await page.getByRole('textbox', { name: 'List name' }).fill('Funds');
    await page.getByRole('button', { name: 'Make and add' }).click();
    await expect(
      page.getByRole('button', { name: 'Funds', pressed: true }),
    ).toBeVisible();
    await expect(page.locator('[data-popover]')).toMatchThemeScreenshots();

    await page.getByRole('link', { name: 'Open watchlists' }).click();
    await page.waitForURL('**/portfolio/watchlists');
    await expect(
      page.getByRole('table', { name: 'Funds' }).getByRole('row', {
        name: 'CGRX',
      }),
    ).toBeVisible();
  });
});

test.describe('Mobile Watchlists', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await new ConfigurationPage(page).createPortfolioTestFile();
    await removeEveryWatchlist(page);
  });

  test.afterEach(async () => {
    await removeEveryWatchlist(page);
    await page?.close();
  });

  test('shows two lines a ticker, and edits one', async () => {
    const portfolio = await new MobileNavigation(page).goToPortfolioPage();
    await expect(portfolio.holdings).toBeVisible();
    await page.getByRole('link', { name: 'Watchlists' }).click();
    await page.waitForURL('**/portfolio/watchlists');
    await page.getByRole('button', { name: 'Make a list' }).click();
    await addTicker(page, 'Watchlist', 'harbor', 'HDVX');
    await addTicker(page, 'Watchlist', 'fern', 'FERN');

    const list = page.getByRole('list', { name: 'Watchlist' });
    await list.getByRole('button', { name: 'Edit HDVX' }).click();
    const editor = page.getByRole('group', { name: 'Edit HDVX' });
    await editor.getByRole('button', { name: 'Rises to' }).click();
    await editor.getByRole('textbox', { name: 'Target price' }).fill('50');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(list.getByRole('listitem', { name: 'HDVX' })).toContainText(
      'Rises to 50.00',
    );
    await expect(list.getByRole('listitem', { name: 'FERN' })).toContainText(
      'Held',
    );
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();
  });
});
