import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import type { PortfolioPage } from './page-models/portfolio-page';

// The portfolio project's server has the financial store on, and
// `/dev/demo?portfolio=1` loads the invented fixture brokerage. Its prices
// are dated 2026-12-10, so both accounts read as out of date on any later
// day, and the screenshots stay the same.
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

  test('shows the fixture brokerage, valued and flagged', async () => {
    await expect(portfolioPage.cell('Value')).toContainText('7,838.11');
    await expect(portfolioPage.cell('Value')).toContainText('2 accounts');
    await expect(portfolioPage.cell('Unrealized gain')).toContainText(
      '+855.64',
    );
    await expect(portfolioPage.cell('Unrealized gain')).toContainText(
      'partial · basis unknown for 1 holding',
    );
    await expect(portfolioPage.cell('Cash')).toContainText('1,852.46');
    await expect(page.getByText('! 2 accounts are out of date')).toBeVisible();

    for (const name of ['Fixture Brokerage Taxable', 'Fixture Brokerage IRA']) {
      await expect(await portfolioPage.column(name, 'Status')).toHaveText(
        '! prices out of date',
      );
    }
    await expect(
      await portfolioPage.column('Fixture Brokerage Taxable', 'Value'),
    ).toHaveText('3,275.77');

    await expect(page).toMatchThemeScreenshots();
  });

  test('Wealth says it leaves the brokerage out until it is in the budget', async () => {
    await new Navigation(page).goToWealthPage();
    await expect(page.getByRole('note')).toContainText(
      'Not counting 2 connected accounts that are not in this budget.',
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
