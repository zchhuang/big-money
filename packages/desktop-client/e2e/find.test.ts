import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';

/** The find bar is the desktop app's; a web browser has its own. */
test.describe('Find in the desktop app', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage({ userAgent: 'Electron playwright' });
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('marks the matches on a page and steps through them', async () => {
    await page.goto('/wealth');
    await expect(page.getByTestId('net-worth')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+f');
    const bar = page.getByRole('search', { name: 'Find on this page' });
    await page.keyboard.type('by hand');
    await expect(bar.getByRole('status')).toHaveText(/^1 of \d+$/);
    const marked = () =>
      page.evaluate(() =>
        [...(CSS.highlights.get('find-current') ?? [])].map(String),
      );
    await expect.poll(marked).toEqual(['by hand']);

    await page.keyboard.press('Enter');
    await expect(bar.getByRole('status')).toHaveText(/^2 of \d+$/);
    await page.keyboard.press('Escape');
    await expect(bar).not.toBeVisible();
    await expect.poll(marked).toEqual([]);
  });

  test('uses the search of a page that has one', async () => {
    await page.goto('/accounts');
    const search = page.getByPlaceholder('Search', { exact: true });
    await expect(search).toBeVisible();
    await page.keyboard.press('ControlOrMeta+f');
    await expect(search).toBeFocused();

    await page.keyboard.press('ControlOrMeta+f');
    await expect(
      page.getByRole('search', { name: 'Find on this page' }),
    ).toBeVisible();
  });
});
