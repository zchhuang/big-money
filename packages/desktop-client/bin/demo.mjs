import { randomBytes } from 'node:crypto';
import { once } from 'node:events';

import { chromium, expect } from '@playwright/test';

import { AccountAuthPage } from '../e2e/page-models/account-auth-page.ts';
import { PortfolioPage } from '../e2e/page-models/portfolio-page.ts';

export async function showDemo(baseURL, smoke, signal) {
  const browser = await chromium.launch({
    channel: 'chromium',
    headless: smoke,
    args: ['--window-size=1280,840'],
    handleSIGINT: false,
    handleSIGTERM: false,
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
    await page.goto('/dev/demo?portfolio=1');
    await expect(page.getByTestId('budget-name')).toHaveText('Test Budget', {
      timeout: 60_000,
    });
    await page.waitForURL('**/wealth');
    if (smoke) {
      await page.getByRole('link', { name: 'Portfolio', exact: true }).click();
      await new PortfolioPage(page).holding('HTMX').waitFor();
      console.log('Demo verified: Test Budget and sample holdings loaded.');
    } else {
      console.log(
        'Demo ready. Close the window or press Ctrl+C to discard this session.',
      );
      if (!page.isClosed()) await once(page, 'close');
    }
  } finally {
    signal.removeEventListener('abort', close);
    await browser.close();
  }
}
