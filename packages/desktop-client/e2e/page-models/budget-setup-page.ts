import type { Locator, Page } from '@playwright/test';

export class BudgetSetupPage {
  readonly page: Page;
  readonly root: Locator;
  readonly headline: Locator;
  readonly steps: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('budget-setup');
    this.headline = this.root.getByRole('heading', { level: 2 }).first();
    this.steps = this.root.getByRole('navigation', { name: 'Steps' });
  }

  /** From an empty month on Budget, the way a person gets here. */
  async open() {
    await this.page
      .getByRole('button', { name: 'Set up from your spending' })
      .click();
    await this.headline.waitFor();
  }

  /** The bar's button that goes on to the next step. */
  async next(name: string) {
    await this.root.getByRole('button', { name, exact: true }).click();
  }

  choices(payee: string) {
    return this.root.getByRole('group', { name: `What ${payee} is` });
  }

  async choose(payee: string, kind: string) {
    await this.choices(payee)
      .getByRole('button', { name: new RegExp(`^${kind}(, suggested)?$`) })
      .click();
  }

  amount(category: string) {
    return this.root.getByRole('textbox', {
      name: `Amount for ${category}`,
      exact: true,
    });
  }

  async openCategory(category: string) {
    await this.root
      .getByRole('button', { name: new RegExp(`^${category}`) })
      .first()
      .click();
  }
}
