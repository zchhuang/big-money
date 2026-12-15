import type { Locator, Page } from '@playwright/test';

export class WealthPage {
  readonly page: Page;
  readonly netWorth: Locator;
  readonly ranges: Locator;
  readonly recentChanges: Locator;
  readonly needsAttention: Locator;

  constructor(page: Page) {
    this.page = page;
    this.netWorth = page.getByTestId('net-worth');
    this.ranges = page.getByRole('group', { name: 'Chart range' });
    this.recentChanges = page.getByRole('region', { name: 'Recent changes' });
    this.needsAttention = page.getByRole('region', { name: 'Needs attention' });
  }

  /** Every part of the page loads on its own; this waits for the last. */
  async waitFor(options?: Parameters<Locator['waitFor']>[0]) {
    await this.netWorth.waitFor(options);
    await this.recentChanges.waitFor(options);
    await this.page.getByRole('region', { name: / budget$/ }).waitFor(options);
  }

  side(name: 'Assets' | 'Liabilities') {
    return this.page.getByRole('table', { name, exact: true });
  }

  /** The row of a class, such as Cash, or of an account. */
  row(name: string) {
    return this.page.getByRole('row').filter({
      has: this.page.getByRole('rowheader', {
        name: new RegExp(`^.?\\s*${name}`),
      }),
    });
  }
}
