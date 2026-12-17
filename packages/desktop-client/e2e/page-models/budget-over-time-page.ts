import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export class BudgetOverTimePage {
  readonly page: Page;
  readonly root: Locator;
  readonly month: Locator;
  readonly months: Locator;
  readonly toBudget: Locator;
  readonly spent: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('budget-over-time');
    this.month = page.getByTestId('over-time-month');
    this.months = page.getByRole('toolbar', {
      name: 'All spending, month by month',
    });
    this.toBudget = page.getByRole('button', { name: 'To budget' });
    this.spent = page.getByRole('group', { name: 'Spent' });
  }

  async waitFor(...options: Parameters<Locator['waitFor']>) {
    await this.month.waitFor(...options);
  }

  group(name: string) {
    return this.page.getByRole('region', { name, exact: true });
  }

  /** Unfolds a group, which hides its categories until then. */
  async openGroup(name: string) {
    await this.group(name)
      .getByRole('button', { name: new RegExp(`^${name}`), expanded: false })
      .click();
  }

  budgeted(category: string) {
    return this.page.getByRole('button', { name: `Budgeted for ${category}` });
  }

  left(category: string) {
    return this.page.getByRole('button', { name: `Left in ${category}` });
  }

  async assign(category: string, amount: string) {
    await this.budgeted(category).click();
    const field = this.page.getByRole('textbox', {
      name: `Budgeted for ${category}`,
    });
    await field.fill(amount);
    await field.press('Enter');
  }

  /** Types the amount in the move menu that just opened. */
  async fillMove(amount: string) {
    const field = this.page.locator('[data-popover] input').first();
    // The menu focuses its amount a moment after it opens, which would take
    // the focus back from whatever is typed in before.
    await expect(field).toBeFocused();
    await field.fill(amount);
  }

  /** Fills the move or cover menu that is open. */
  async pickCategory(category: string) {
    const popover = this.page.locator('[data-popover]').first();
    await popover.getByPlaceholder('(none)').fill(category);
    await this.page.keyboard.press('Enter');
    await popover.getByRole('button', { name: 'Transfer' }).click();
  }
}
