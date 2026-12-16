import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';

test.describe('Undo', () => {
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    await page.goto('/');
    await new ConfigurationPage(page).createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('takes back a budgeted amount with one press', async () => {
    const cell = page
      .getByTestId('budget-table')
      .getByTestId('row')
      .nth(1)
      .getByTestId('budget')
      .first();
    const before = await cell.innerText();

    await cell.click();
    await page.keyboard.type('4321');
    await page.keyboard.press('Enter');
    await expect(cell).toHaveText('4,321.00');

    // Enter opened the next amount: leave it as it is.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    await expect(page.getByTestId('budget-table').locator('input')).toHaveCount(
      0,
    );
    await page.keyboard.press('ControlOrMeta+z');
    await expect(cell).toHaveText(before);
  });

  test('says what was deleted in Rules, and brings it back', async () => {
    const rulesPage = await new Navigation(page).goToRulesPage();
    const editRuleModal = await rulesPage.createNewRule();
    await editRuleModal.fill({
      conditions: [{ field: 'payee', op: 'is', value: 'Kroger' }],
      actions: [{ field: 'category', value: 'General' }],
    });
    await editRuleModal.save();

    const rule = page.getByTestId('row').filter({ hasText: 'Kroger' });
    await expect(rule).toHaveCount(1);
    await rule.click({ button: 'right' });
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(rule).toHaveCount(0);

    const notice = page
      .getByRole('alert')
      .filter({ hasText: '1 rule deleted.' });
    await notice.getByRole('button', { name: 'Undo' }).click();
    await expect(rule).toHaveCount(1);
    await expect(notice).toHaveCount(0);
  });
});
