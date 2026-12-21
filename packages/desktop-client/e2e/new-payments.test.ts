import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { addUnusualPayments, addYearOfSpending } from './spending-history';

test.describe('New payments that are not like the others', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    // From 1800px wide the review lane is docked beside the table.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await new ConfigurationPage(page).createEmptyFile();
    await addYearOfSpending(page);
    await addUnusualPayments(page);
    await page.goto('/accounts');
  });

  test.afterEach(async () => {
    await page?.close();
  });

  const list = () =>
    page.getByRole('list', { name: 'Payments that are not like the others' });
  const tires = () =>
    list().getByRole('listitem').filter({ hasText: 'Sample Tires' });
  const tableCategory = () =>
    page
      .getByTestId('row')
      .filter({ hasText: 'Sample Tires' })
      .getByTestId('category');
  const press = (action: string) =>
    tires()
      .getByRole('button', { name: new RegExp(`^${action}`) })
      .click();
  const undo = () =>
    page.getByRole('button', { name: 'Undo', exact: true }).click();

  test('move outside the month when pressed, and Undo takes it back', async () => {
    await expect(tires()).toHaveCount(1);
    await expect(tires()).toContainText('Looks like a one-off');
    await expect(tires()).toContainText('15× a usual Car month');
    await expect(list().getByRole('listitem')).toHaveCount(2);
    await expect(list()).toContainText('Money moved');
    // Nothing moved by itself.
    await expect(tableCategory()).toHaveText('Car');
    const lane = page.getByRole('region', { name: 'Needs you' });
    await expect(lane).toContainText('3 need a category');
    await expect(lane).toMatchThemeScreenshots();

    await press('Move outside the month');
    await expect(tires()).toHaveCount(0);
    await expect(tableCategory()).toHaveText('One-offs');

    // The one-off is outside the month right away, with no reload.
    await undo();
    await expect(tableCategory()).toHaveText('Car');
    await expect(tires()).toHaveCount(1);
  });

  test('are asked about once, whatever the answer', async () => {
    for (const answer of ['Usual', 'Every year', 'Dismiss']) {
      await press(answer);
      await expect(tires()).toHaveCount(0);
      await expect(tableCategory()).toHaveText('Car');
      await undo();
      await expect(tires()).toHaveCount(1);
    }
    await press('Dismiss');
    await expect(tires()).toHaveCount(0);
    await page.reload();
    await expect(list().getByRole('listitem')).toHaveCount(1);
    await expect(tires()).toHaveCount(0);
  });
});
