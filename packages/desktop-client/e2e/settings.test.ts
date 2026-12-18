import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { ConfigurationPage } from './page-models/configuration-page';
import { Navigation } from './page-models/navigation';
import type { SettingsPage } from './page-models/settings-page';

test.describe('Settings', () => {
  let page: Page;
  let navigation: Navigation;
  let settingsPage: SettingsPage;
  let configurationPage: ConfigurationPage;

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    navigation = new Navigation(page);
    configurationPage = new ConfigurationPage(page);

    await page.goto('/');
    await configurationPage.createTestFile();

    settingsPage = await navigation.goToSettingsPage();
  });

  test.afterEach(async () => {
    await page?.close();
  });

  test('checks the page visuals', async () => {
    await expect(page).toMatchThemeScreenshots();
  });

  test('downloads the export of the budget', async () => {
    const downloadPromise = page.waitForEvent('download');

    await settingsPage.exportData();

    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/^\d{4}-\d{2}-\d{2}-.*.zip$/);
  });

  test('makes a read-only key that works until it is removed', async () => {
    const { settings } = settingsPage;
    await settings.getByLabel('Key name').fill('Assistant');
    await settings.getByRole('button', { name: 'Create key' }).click();
    const key = await settings
      .getByRole('region', { name: 'New read-only key' })
      .getByText(/^bmread_/)
      .textContent();
    const validate = () =>
      page.request.get('/account/validate', {
        headers: { 'X-Actual-Token': key ?? '' },
      });
    expect((await (await validate()).json()).data.readOnly).toBe(true);

    await settings.getByRole('button', { name: 'Remove Assistant' }).click();
    await expect(settings.getByText('Never used')).toHaveCount(0);
    expect((await validate()).status()).toBe(401);
  });

  test('moves pages between the tabs and the … menu', async () => {
    // The pages chosen in settings are the desktop tabs.
    const bar = page.getByTestId('app-navigation');
    const toggle = (id: string) =>
      settingsPage.settings
        .locator(`label[for="toggle-sidebar-item-${id}"]`)
        .click();
    await expect(
      settingsPage.settingsNav.getByRole('link', { name: 'Payees' }),
    ).toBeVisible();
    await toggle('payees');
    await toggle('portfolio');
    await expect(bar.getByRole('link', { name: 'Payees' })).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Portfolio' })).toHaveCount(0);
    await expect(
      settingsPage.settingsNav.getByRole('link', { name: 'Payees' }),
    ).toHaveCount(0);

    const more = await navigation.openMorePages();
    await expect(more.getByRole('link', { name: 'Payees' })).toHaveCount(0);
    await more.getByRole('link', { name: 'Portfolio' }).click();
    await expect(page).toHaveURL(/\/portfolio$/);
    await expect(
      bar.getByRole('button', { name: /^Portfolio\s*, current page/ }),
    ).toBeVisible();

    await bar.getByRole('link', { name: 'Payees' }).click();
    await expect(page).toHaveURL(/\/payees$/);
  });

  test('moves tabs that do not fit into the … menu', async () => {
    const bar = page.getByTestId('app-navigation');
    const tabs = bar.getByRole('link');
    await expect(tabs).toHaveCount(4);
    await page.setViewportSize({ width: 520, height: 800 });
    await expect(async () => {
      expect(await tabs.count()).toBeLessThan(4);
    }).toPass();

    const more = await navigation.openMorePages();
    // The open menu hides the bar from roles, and a resize settles in steps.
    const shown = bar.locator('a').filter({ visible: true });
    await expect(async () => {
      const all = [
        ...(await shown.allTextContents()),
        ...(await more.getByRole('link').allTextContents()),
      ];
      for (const name of ['Wealth', 'Budget', 'Accounts', 'Portfolio']) {
        expect(all.filter(label => label === name)).toHaveLength(1);
      }
    }).toPass();
    // The last tab is the first to move into the menu.
    await more.getByRole('link', { name: 'Portfolio' }).click();
    await expect(page).toHaveURL(/\/portfolio$/);
    await expect(
      bar.getByRole('button', { name: /^Portfolio\s*, current page/ }),
    ).toBeInViewport({ ratio: 1 });
  });

  test('keeps the global CSS override readable after switching themes', async () => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.route('**/customThemeCatalog.json', route =>
      route.fulfill({
        json: [{ name: 'Test theme', repo: 'test/theme', mode: 'light' }],
      }),
    );
    await page.route('**/test/theme/refs/heads/main/actual.css*', route =>
      route.fulfill({ body: ':root { --color-pageBackground: #eeeeee; }' }),
    );
    await expect(async () => {
      await page.evaluate(() => window.Actual.setTheme('dark'));
      await expect(page.locator('[data-theme]')).toHaveAttribute(
        'data-theme',
        'dark',
        { timeout: 1000 },
      );
    }).toPass({ timeout: 15000 });
    await page.getByRole('button', { name: 'Normal', exact: true }).click();
    await page
      .getByRole('button', { name: 'Custom theme', exact: true })
      .click();
    await page.getByRole('button', { name: 'Test theme', exact: true }).click();
    const css = ':root { --color-pageBackground: #abcdef; }';
    await page.getByRole('textbox', { name: 'Custom Theme CSS' }).fill(css);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    const indicator = page.getByRole('button', {
      name: 'Custom CSS override active — click to edit',
    });
    let currentTheme = 'Test theme';
    for (const nextTheme of ['Late', 'Normal']) {
      await page
        .getByRole('button', { name: currentTheme, exact: true })
        .click();
      await page.getByRole('button', { name: nextTheme, exact: true }).click();
      await expect(indicator).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() =>
            getComputedStyle(document.documentElement)
              .getPropertyValue('--color-pageBackground')
              .trim(),
          ),
        )
        .toBe('#abcdef');
      currentTheme = nextTheme;
    }

    // Rendered only in the desktop layout of the settings screen.
    const desktopSettingsMenu = page.getByRole('navigation', {
      name: 'Settings',
      exact: true,
    });
    for (const width of [1024, 800, 375]) {
      if (width === 375) {
        // So that its absence below means the phone layout, not a wrong name.
        await expect(desktopSettingsMenu).toBeVisible();
      }
      await page.setViewportSize({ width, height: 900 });
      if (width === 375) {
        // The phone tab bar replaces the desktop top navigation.
        await expect(
          page
            .getByRole('navigation', { name: 'Main navigation' })
            .getByRole('link', { name: /^More/ }),
        ).toBeVisible();
        // The settings screen follows the window width 250 ms late and
        // remounts its sections when it switches to the phone layout, which
        // would close the theme editor opened below. Wait for that switch:
        // the desktop settings menu goes away.
        await expect(desktopSettingsMenu).toHaveCount(0);
      }
      await indicator.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: test.info().outputPath(`normal-${width}.png`),
      });
      const indicatorBounds = await indicator.boundingBox();
      const lightBounds = await page
        .getByRole('button', { name: 'Normal', exact: true })
        .boundingBox();
      if (!indicatorBounds || !lightBounds) {
        throw new Error('Missing theme controls');
      }
      const overlapsLightSelector =
        indicatorBounds.x < lightBounds.x + lightBounds.width &&
        indicatorBounds.x + indicatorBounds.width > lightBounds.x &&
        indicatorBounds.y < lightBounds.y + lightBounds.height &&
        indicatorBounds.y + indicatorBounds.height > lightBounds.y;
      expect(overlapsLightSelector).toBe(false);
      await expect(indicator).toBeInViewport();
    }
    await indicator.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('textbox', { name: 'Custom Theme CSS' }),
    ).toHaveValue(css);
    await page.getByRole('textbox', { name: 'Custom Theme CSS' }).fill('');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(indicator).toBeHidden();
    await expect(page.locator('#custom-theme-active')).toHaveCount(0);
  });
});
