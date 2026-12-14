import type { Locator, Page } from '@playwright/test';

export class PortfolioPage {
  readonly page: Page;
  readonly strip: Locator;
  readonly accounts: Locator;

  constructor(page: Page) {
    this.page = page;
    this.strip = page.getByRole('group', { name: 'Portfolio', exact: true });
    this.accounts = page.getByRole('table', { name: 'Investment accounts' });
  }

  async waitFor(options?: Parameters<Locator['waitFor']>[0]) {
    await this.accounts.waitFor(options);
  }

  cell(name: string) {
    return this.strip.getByRole('group', { name, exact: true });
  }

  account(name: string) {
    return this.accounts.getByRole('row', { name });
  }

  /** An account's cell in the column with this header. */
  async column(account: string, header: string) {
    const headers = await this.accounts
      .getByRole('columnheader')
      .allTextContents();
    const index = headers.indexOf(header);
    if (index === -1) throw new Error(`No "${header}" column`);
    return this.account(account).getByRole('cell').nth(index);
  }
}
