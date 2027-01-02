import { randomBytes } from 'node:crypto';

import { chromium, expect } from '@playwright/test';

import { AccountAuthPage } from '../e2e/page-models/account-auth-page.ts';
import { PortfolioPage } from '../e2e/page-models/portfolio-page.ts';

export async function showDemo(
  baseURL: string,
  smoke: boolean,
  signal: AbortSignal,
  channel: 'chromium' | 'chrome' = 'chromium',
) {
  signal.throwIfAborted();
  const browser = await chromium.launch({
    channel,
    chromiumSandbox: true,
    headless: smoke,
    args: ['--window-size=1280,840'],
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  const close = () => {
    void browser.close();
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    signal.throwIfAborted();
    const page = await browser.newPage({
      baseURL,
      locale: 'en-US',
      viewport: null,
    });
    // The file switcher is hidden at narrow widths. Emulate desktop layout
    // only during setup, without resizing the user's window.
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 760,
      deviceScaleFactor: 0,
      mobile: false,
    });
    page.setDefaultTimeout(60_000);
    const account = new AccountAuthPage(page);
    console.log('Creating a disposable local demo account…');
    await page.goto('/');
    const uploaded = page.context().waitForEvent('response', {
      timeout: 60_000,
      predicate: response =>
        response.url() === baseURL + '/sync/upload-user-file' && response.ok(),
    });
    await Promise.all([
      account.signUp(
        'demo@example.test',
        randomBytes(24).toString('base64url'),
      ),
      uploaded,
    ]);
    await page.getByTestId('budget-name').waitFor();
    await account.switchFile();
    console.log('Loading the sample budget and investments…');
    // The app can still open Wealth after a failed fixture request.
    const [fixture] = await Promise.all([
      page.context().waitForEvent('response', {
        timeout: 60_000,
        predicate: response =>
          response.url() === baseURL + '/financial/dev/portfolio-fixture' &&
          response.request().method() === 'POST',
      }),
      page.goto('/dev/demo?portfolio=1'),
    ]);
    if (!fixture.ok() || (await fixture.json())?.status !== 'ok') {
      throw new Error('Could not load the sample investments.');
    }
    await expect(page.getByTestId('budget-name')).toHaveText('Test Budget', {
      timeout: 60_000,
    });
    await page.waitForURL('**/wealth');
    if (smoke) {
      await page.getByRole('link', { name: 'Portfolio', exact: true }).click();
      await new PortfolioPage(page).holding('HTMX').waitFor();
      console.log('Demo verified: Test Budget and sample holdings loaded.');
    } else {
      await session.send('Emulation.clearDeviceMetricsOverride');
      await session.detach();
      console.log(
        'Demo ready. Close the window or press Ctrl+C to discard this session.',
      );
      if (!page.isClosed()) {
        await new Promise<void>(resolve => page.once('close', () => resolve()));
      }
    }
  } finally {
    signal.removeEventListener('abort', close);
    await browser.close();
  }
}
