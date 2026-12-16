import type { Locator, Page } from '@playwright/test';

import { ScheduleEditModal } from './schedule-edit-modal';

export class SchedulesPage {
  readonly page: Page;
  readonly addNewScheduleButton: Locator;
  readonly schedulesTableRow: Locator;

  constructor(page: Page) {
    this.page = page;

    this.addNewScheduleButton = this.page.getByRole('button', {
      name: 'Add new schedule',
    });
    this.schedulesTableRow = this.page.getByRole('main').getByTestId('row');
  }

  /**
   * Open the schedule edit modal.
   */
  async addNewSchedule() {
    await this.addNewScheduleButton.click();

    return new ScheduleEditModal(this.page.getByTestId('schedule-edit-modal'));
  }

  /**
   * The rows of one schedule, by its name; a schedule has one for each date
   * it is expected on this month.
   */
  getSchedule(name: string) {
    return this.schedulesTableRow.filter({
      has: this.page.getByRole('button', { name, exact: true }),
    });
  }

  /** What one row says. */
  getDetails(row: Locator) {
    return {
      payee: row.getByRole('rowheader').getByRole('button'),
      account: row.getByTestId('account'),
      date: row.getByTestId('date'),
      status: row.getByTestId('status'),
      amount: row.getByTestId('amount'),
    };
  }

  /** The payments already made this month; they start folded. */
  async showPaid() {
    await this.page
      .getByRole('region', { name: /^Paid in/ })
      .getByRole('button', { name: 'Show' })
      .click();
  }

  async openMenu(row: Locator) {
    await row.getByRole('button', { name: /^More for/ }).click();
  }

  async performAction(row: Locator, actionName: string) {
    await this.openMenu(row);
    await this.page
      .getByRole('menu')
      .getByRole('button', { name: actionName, exact: true })
      .click();
  }

  /** Checks what the app said it did, and closes it before it covers a row. */
  async closeMessage(text: string) {
    const message = this.page.getByRole('alert').filter({ hasText: text });
    await message.getByRole('button', { name: 'Close' }).click();
    await message.waitFor({ state: 'detached' });
  }
}
