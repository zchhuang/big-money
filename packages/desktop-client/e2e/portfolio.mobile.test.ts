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

  test('opens from More and shows each account with its status', async () => {
    await expect(portfolioPage.cell('Value')).toContainText('7,838.11');
    await expect(portfolioPage.status('Fixture Brokerage IRA')).toHaveText(
      '! prices out of date',
    );
    await expect(
      portfolioPage
        .account('Fixture Brokerage IRA')
        .getByRole('cell', { name: 'Value' }),
    ).toHaveText('4,562.34');

    await expect(page).toMatchThemeScreenshots();
  });
});
