import type { Page } from '@playwright/test';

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

  test('measures the change over the range chosen', async () => {
    const range = (name: string) =>
      wealthPage.ranges.getByRole('button', { name, exact: true });
    await expect(range('1Y')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('past year')).toBeVisible();
    await range('3M').click();
    await expect(page.getByText('past 3 months')).toBeVisible();
    await expect(page.getByText('past year')).toHaveCount(0);
  });

  test('remembers the group chosen for an account kept by hand', async () => {
    const vanguard = page.getByRole('button', {
      name: 'Entered by hand. Change the group of Vanguard 401k',
    });
    await expect(wealthPage.row('Investments')).toHaveCount(0);
    await vanguard.click();
    await page.getByRole('button', { name: 'Investments' }).click();
    await expect(wealthPage.row('Investments')).toBeVisible();

    await page.reload();
    await wealthPage.waitFor();
    await expect(wealthPage.row('Investments')).toBeVisible();
  });
});
