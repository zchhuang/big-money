import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';
import type { PortfolioPage } from './page-models/portfolio-page';

// As portfolio.test.ts, at phone width: Portfolio is on the More page.
test.describe('Mobile Portfolio', () => {
  let page: Page;
  let portfolioPage: PortfolioPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await new ConfigurationPage(page).createPortfolioTestFile();
    portfolioPage = await new MobileNavigation(page).goToPortfolioPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('opens from More and shows every holding, then each account', async () => {
    await expect(portfolioPage.cell('Portfolio value')).toContainText(
      '197,879.76',
    );
    await expect(portfolioPage.holding('HTMX')).toContainText(
      '202.712 × 284.16',
    );
    await expect(portfolioPage.account('Roth IRA')).toContainText('27,329.91');
    // The pointer still rests where More was clicked; take it off the page.
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();

    await portfolioPage.holdings.getByRole('button', { name: 'Day' }).click();
    await expect(portfolioPage.holding('MT50')).toContainText(
      'no price since Dec 9',
    );
    await portfolioPage.holding('HTMX').scrollIntoViewIfNeeded();
    await expect(portfolioPage.holdings).toMatchThemeScreenshots();
  });

  test('draws the latest session of everything held', async () => {
    await page
      .getByRole('group', { name: 'Chart range' })
      .getByRole('button', { name: '1D' })
      .click();
    await expect(
      page.getByRole('group', { name: 'Change over the day' }),
    ).toContainText('since the close before Thu, Dec 10');
    // The last of nine ranges is not cut off.
    await expect(
      page
        .getByRole('group', { name: 'Chart range' })
        .getByRole('button', { name: 'All' }),
    ).toBeInViewport({ ratio: 1 });
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();
  });

  test('opens an account and goes back', async () => {
    await portfolioPage.accounts
      .getByRole('link', { name: 'Brokerage' })
      .click();
    await expect(
      page.getByRole('region', { name: 'How fresh is it?' }),
    ).toBeVisible();
    // Off the range picker, which lights up under the pointer.
    await page.mouse.move(300, 130);
    await expect(page).toMatchThemeScreenshots();

    await page.getByRole('button', { name: 'Back' }).click();
    await portfolioPage.waitFor();
  });

  test('opens a holding from anywhere on its line', async () => {
    // Its value, at the other end from its name.
    const line = portfolioPage.holding('HTMX');
    const box = await line.boundingBox();
    await line.click({ position: { x: (box?.width ?? 0) - 10, y: 12 } });
    await expect(
      page.getByRole('region', { name: 'Where you hold it' }),
    ).toContainText('57,602.64');
    // Market data has drawn the price, and the value back to the trades.
    await expect(
      page.getByRole('group', { name: 'Change over the range' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Value over time' }),
    ).toContainText('times the market close');
    await expect(page).toMatchThemeScreenshots();

    await page.getByRole('button', { name: 'Back' }).click();
    await portfolioPage.waitFor();
  });
});
