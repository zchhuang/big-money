import type { Locator, Page } from '@playwright/test';

/** Connections, on desktop and phone: the Plaid list and its way in. */
export class ConnectionsPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly notSetUp: Locator;
  readonly addByHandButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByText('Connections', { exact: true }).first();
    this.notSetUp = page.getByText(
      'Connecting accounts is not set up on this server',
    );
    this.addByHandButton = page.getByRole('button', {
      name: 'Add an account by hand',
    });
  }

  async waitFor() {
    // The e2e server has no Plaid keys, so the page settles on this state.
    await this.notSetUp.waitFor();
  }
}
