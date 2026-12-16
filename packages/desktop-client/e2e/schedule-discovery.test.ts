import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

// Exposed only by the test build; this declaration stays local to this module.
declare const window: Window & {
  $send: <T>(name: string, args?: unknown) => Promise<T>;
};

test('reviews annual evidence, persists dismissal, restores and creates a schedule', async ({
  browser,
}, testInfo) => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  try {
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
    await page.evaluate(async () => {
      const send = window.$send;
      const account = await send<string>('account-create', {
        name: 'Discovery demo card',
        balance: 0,
      });
      const payee = await send<string>('payee-create', {
        name: 'Annual demo service',
      });
      await send('transactions-batch-update', {
        added: ['2025-01-10', '2026-01-10'].map(date => ({
          id: crypto.randomUUID(),
          account,
          payee,
          date,
          amount: -9900,
        })),
        runTransfers: false,
      });
    });
    // The scan that runs by itself after an import; off in e2e runs.
    await page.evaluate(() => window.$send('schedule/discover'));
    const suggestionsFor = (count: number) =>
      // Open on Schedules, the "…" menu carries its name and its counts.
      page.getByTestId('app-navigation').getByRole('button', {
        name: new RegExp(`^Schedules.*, ${count} suggestions to review$`),
      });
    const navigation = new Navigation(page);
    await navigation.goToSchedulesPage();
    const found = Number(await page.getByTestId('found-count').innerText());
    await expect(suggestionsFor(found)).toBeVisible();
    const suggestion = page
      .getByTestId('suggestion')
      .filter({ hasText: 'Annual demo service' });
    await page.getByRole('button', { name: 'Review suggestions' }).click();
    await expect(suggestion).toContainText('2 transactions, last seen');
    await expect(suggestion).toContainText('−99.00');

    // Dismissed and brought back on the page itself.
    await page
      .getByRole('button', { name: 'Dismiss Annual demo service' })
      .click();
    await expect(suggestion).toHaveCount(0);
    await expect(suggestionsFor(found - 1)).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(suggestion).toBeVisible();

    await page.getByRole('button', { name: 'Find schedules' }).click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByText('Annual demo service', { exact: true }),
    ).toBeVisible();
    const row = dialog
      .getByTestId('row')
      .filter({ hasText: 'Annual demo service' });
    await expect(row).toContainText('Based on 2 transactions');
    await expect(row).toContainText('Last observed');
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath('recurring-review.png'),
    });
    await page.setViewportSize({ width: 760, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath('recurring-review-narrow.png'),
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await row.click();
    await dialog.getByRole('button', { name: 'Dismiss selected' }).click();
    await expect(
      dialog.getByText('Annual demo service', { exact: true }),
    ).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(suggestionsFor(found - 1)).toBeVisible();
    await page.evaluate(() => window.$send('schedule/discover'));
    await page.reload();
    await expect(suggestionsFor(found - 1)).toBeVisible();
    await page.getByRole('button', { name: 'Find schedules' }).click();
    await expect(
      dialog.getByText('Annual demo service', { exact: true }),
    ).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Restore dismissed' }).click();
    await expect(row).toBeVisible();
    await row.click();
    await dialog.getByRole('button', { name: 'Create schedules' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByTestId('row').filter({ hasText: 'Annual demo service' }),
    ).toBeVisible();

    // Accepting on the page links the payments it was found in.
    const other = page.getByTestId('suggestion').first();
    await page.getByRole('button', { name: 'Review suggestions' }).click();
    const before = Number(await page.getByTestId('found-count').innerText());
    await other.getByRole('button', { name: /^Accept/ }).click();
    await expect(page.getByRole('status')).toContainText('is tracked now.');
    await expect(page.getByTestId('found-count')).toHaveText(
      String(before - 1),
    );
  } finally {
    await page.close();
  }
});
