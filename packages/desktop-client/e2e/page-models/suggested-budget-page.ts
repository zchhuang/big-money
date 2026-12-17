import type { Locator, Page } from '@playwright/test';

import { BudgetOverTimePage } from './budget-over-time-page';

export class SuggestedBudgetPage {
  readonly page: Page;
  readonly root: Locator;
  readonly headline: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('suggested-budget');
    // After the month's own heading.
    this.headline = this.root.getByRole('heading', { level: 2 }).nth(1);
  }

  /** From Budget, the way a person gets here. */
  async open() {
    await this.page.getByRole('button', { name: 'Fill the month' }).click();
    await this.page
      .getByRole('button', { name: 'Suggest from my spending' })
      .click();
    await this.headline.waitFor();
  }

  tick(category: string) {
    return this.root.getByRole('checkbox', {
      name: `Budget ${category}`,
      exact: true,
    });
  }

  amount(category: string) {
    return this.root.getByRole('textbox', {
      name: `Amount for ${category}`,
      exact: true,
    });
  }

  async apply(count: number) {
    await this.root
      .getByRole('button', { name: `Budget ${count} categories`, exact: true })
      .click();
    const budget = new BudgetOverTimePage(this.page);
    await budget.waitFor();
    return budget;
  }
}
