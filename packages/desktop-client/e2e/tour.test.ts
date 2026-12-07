import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';

test.describe('Tour', () => {
  let page: Page;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    configurationPage = new ConfigurationPage(page);

    await page.goto('/');
    await configurationPage.createTestFile();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  async function startTourFromHelpMenu() {
    await page.getByRole('button', { name: 'Help' }).click();
    await page.getByText('Take a tour').click();
    return page.getByTestId('tour-tooltip');
  }

  async function advanceToAddAccountStep(tooltip: Locator) {
    const counter = tooltip.getByText(/^\d+ of \d+$/);
    const title = tooltip.getByText('Add Your Accounts');
    for (let step = 0; step < 10 && !(await title.isVisible()); step++) {
      const shown = (await counter.textContent()) ?? '';
      await tooltip.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(counter).not.toHaveText(shown);
    }
    await expect(title).toBeVisible();
  }

  test('walks through every step of the tour', async () => {
    const tooltip = await startTourFromHelpMenu();

    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Welcome to Know Thy Wealth!');

    const counter = tooltip.getByText(/^\d+ of \d+$/);
    await expect(counter).toBeVisible();
    const total = Number((await counter.textContent())?.match(/of (\d+)/)?.[1]);
    expect(total).toBeGreaterThan(1);

    for (let step = 2; step <= total; step++) {
      await tooltip.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(counter).toHaveText(`${step} of ${total}`);
    }

    await expect(tooltip).toContainText('Getting Help');
    // The add-account step opened the account panel; moving on closes it.
    await expect(
      page.getByRole('dialog', { name: 'Account navigation' }),
    ).toHaveCount(0);
    await tooltip.getByRole('button', { name: 'Finish' }).click();
    await expect(tooltip).not.toBeVisible();
  });

  test('adding an account from its tour step opens the form and ends the tour', async () => {
    const tooltip = await startTourFromHelpMenu();
    await expect(tooltip).toBeVisible();
    await advanceToAddAccountStep(tooltip);

    // A real click: it must reach the button through the tour's spotlight,
    // so an overlay covering it fails here.
    await page.getByTestId('sidebar-add-account').click();

    await expect(
      page.getByRole('heading', { name: 'Add account' }),
    ).toBeVisible();
    await expect(tooltip).not.toBeVisible();
  });

  test('skipping the tour on the add-account step closes the account panel', async () => {
    const tooltip = await startTourFromHelpMenu();
    await expect(tooltip).toBeVisible();
    await advanceToAddAccountStep(tooltip);
    const panel = page.getByRole('dialog', { name: 'Account navigation' });
    await expect(panel).toBeVisible();

    await tooltip.getByRole('button', { name: 'Skip tour' }).click();
    await expect(tooltip).not.toBeVisible();
    await expect(panel).toHaveCount(0);
  });

  test('clicking the dimmed overlay on the add-account step keeps the account panel open', async () => {
    const tooltip = await startTourFromHelpMenu();
    await expect(tooltip).toBeVisible();
    await advanceToAddAccountStep(tooltip);
    const panel = page.getByRole('dialog', { name: 'Account navigation' });
    await expect(panel).toBeVisible();

    // The bottom-right corner is outside the panel, the tooltip and the
    // spotlight, so the click lands on the tour's overlay.
    const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.mouse.click(viewport.width - 5, viewport.height - 5);

    await expect(panel).toBeVisible();
    await expect(tooltip.getByText('Add Your Accounts')).toBeVisible();
  });

  test('skipping the tour dismisses it', async () => {
    const tooltip = await startTourFromHelpMenu();

    await expect(tooltip).toBeVisible();
    await tooltip.getByRole('button', { name: 'Skip tour' }).click();
    await expect(tooltip).not.toBeVisible();
  });
});
