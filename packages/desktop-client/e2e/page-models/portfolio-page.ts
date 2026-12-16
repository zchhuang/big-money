import type { Locator, Page } from '@playwright/test';

export class PortfolioPage {
  readonly page: Page;
  readonly summary: Locator;
  readonly accounts: Locator;
  readonly holdings: Locator;

  constructor(page: Page) {
    this.page = page;
    this.summary = page.getByRole('group', { name: 'Portfolio', exact: true });
    this.accounts = page.getByRole('region', { name: 'Accounts', exact: true });
    this.holdings = page.getByRole('region', { name: 'Every holding' });
  }

  async waitFor(options?: Parameters<Locator['waitFor']>[0]) {
    await this.holdings.waitFor(options);
  }

  cell(name: string) {
    return this.summary.getByRole('group', { name, exact: true });
  }

  account(name: string) {
    return this.accounts.getByRole('listitem', { name });
  }

  /** A holding's row in the table; its line in the list on a phone. */
  holding(ticker: string) {
    return this.holdings
      .getByRole('row')
      .or(this.holdings.getByRole('listitem'))
      .filter({ hasText: ticker });
  }
}
