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

  test('takes back a budgeted amount with one press, and redoes it', async () => {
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
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(cell).toHaveText('4,321.00');
    // Undo is taken at most once in 100ms (`#undo`): a person is slower.
    await page.waitForTimeout(150);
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

  test('takes back a change made to the selected transactions', async () => {
    const accountPage = await new Navigation(page).goToAccountPage(
      'Ally Savings',
    );
    await accountPage.waitFor();
    const marks = [0, 1].map(
      index => accountPage.getNthTransaction(index).notes,
    );
    const before = await Promise.all(marks.map(mark => mark.innerText()));

    await accountPage.selectNthTransaction(0);
    await accountPage.selectNthTransaction(1);
    await accountPage.clickSelectAction('Edit', 'Notes');
    const notes = page.getByRole('dialog').getByRole('textbox');
    await notes.fill('Changed together');
    await notes.press('Enter');
    for (const mark of marks) await expect(mark).toHaveText('Changed together');

    const notice = page
      .getByRole('alert')
      .filter({ hasText: '2 transactions changed.' });
    // The message is above the bar, not over its buttons
    await accountPage.selectionBar
      .getByRole('button', { name: 'Clear' })
      .click({ trial: true });
    const messageBox = await notice.boundingBox();
    const barBox = await accountPage.selectionBar.boundingBox();
    expect(messageBox!.y + messageBox!.height).toBeLessThanOrEqual(barBox!.y);
    await notice.getByRole('button', { name: 'Undo' }).click();
    for (const [index, mark] of marks.entries()) {
      await expect(mark).toHaveText(before[index]);
    }
  });
});
