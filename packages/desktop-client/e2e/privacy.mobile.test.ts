import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { MobileNavigation } from './page-models/mobile-navigation';

/**
 * Amounts a person could read on the screen: text with a figure in it that
 * is drawn, not hidden under privacy mode's squiggles (Redacted Script, or
 * the real figure faded out beneath them).
 */
function readableAmounts(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      const parent = node.parentElement;
      if (!parent || !/\d[\d,]*\.\d\d/.test(text)) continue;
      const box = parent.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      let isHidden = false;
      for (let el: Element | null = parent; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (
          style.opacity === '0' ||
          style.visibility === 'hidden' ||
          style.fontFamily.includes('Redacted')
        ) {
          isHidden = true;
          break;
        }
      }
      if (!isHidden) found.push(text.trim());
    }
    return found;
  });
}

test.describe('Mobile privacy mode', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('hides amounts from the header, and shows them again', async () => {
    const navigation = new MobileNavigation(page);
    await navigation.goToWealthPage();
    const netWorth = page.getByTestId('net-worth');
    await expect(netWorth).toBeVisible();
    expect(await readableAmounts(page)).not.toEqual([]);

    await page.getByRole('button', { name: 'Enable privacy mode' }).click();
    const disable = page.getByRole('button', { name: 'Disable privacy mode' });
    await expect(disable).toBeVisible();
    await expect.poll(() => readableAmounts(page)).toEqual([]);
    // The pointer would reveal what it rests on.
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();

    // It holds across the app: the budget table and an account's list.
    const budgetPage = await navigation.goToBudgetPage();
    await expect(budgetPage.budgetTable).toBeVisible();
    await expect.poll(() => readableAmounts(page)).toEqual([]);
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();

    const accountsPage = await navigation.goToAccountsPage();
    const accountPage = await accountsPage.openNthAccount(0);
    await expect(accountPage.transactions.first()).toBeVisible();
    await expect.poll(() => readableAmounts(page)).toEqual([]);
    await page.mouse.move(0, 0);
    await expect(page).toMatchThemeScreenshots();

    // Off from any main page's header.
    await page.getByRole('button', { name: 'Disable privacy mode' }).click();
    await expect(
      page.getByRole('button', { name: 'Enable privacy mode' }),
    ).toBeVisible();
    await expect
      .poll(async () => (await readableAmounts(page)).length)
      .toBeGreaterThan(0);
  });
});
