import { randomBytes } from 'node:crypto';

import { chromium } from '@playwright/test';
import type { FullConfig } from '@playwright/test';

import { AccountAuthPage } from './page-models/account-auth-page';
import {
  ConfigurationPage,
  waitForBudgetUpload,
} from './page-models/configuration-page';
import { OWNER_ENV } from './page-models/owner';

/**
 * Claims the app server, and the portfolio server when the run has one, by
 * signing up its first account: the owner every test (but the accounts one)
 * signs in as. The password is made here and passed to the test workers in
 * their environment only; the servers and their data are removed when the
 * run ends.
 */
// oxlint-disable-next-line import/no-default-export -- Playwright loads the default export
export default async function globalSetup(config: FullConfig) {
  const baseURLOf = (name: string) =>
    config.projects.find(project => project.name === name)?.use.baseURL;
  const appURL = baseURLOf('app');
  if (!appURL) {
    throw new Error('The app project has no baseURL');
  }

  const email = `e2e-owner-${Date.now()}@example.test`;
  const password = randomBytes(24).toString('base64url');

  await claim(appURL, email, password);
  const portfolioURL = baseURLOf('portfolio');
  if (portfolioURL) {
    await claim(portfolioURL, email, password);
  }

  process.env[OWNER_ENV.email] = email;
  process.env[OWNER_ENV.password] = password;
}

async function claim(baseURL: string, email: string, password: string) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      baseURL,
      userAgent: 'playwright',
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();

    await page.goto('/');
    // Signing up makes, saves and opens the owner's first budget. Closing it
    // before it is saved would race the upload.
    const uploaded = waitForBudgetUpload(context);
    await new AccountAuthPage(page).signUp(email, password);
    await uploaded;
    await page.getByTestId('budget-name').waitFor();
    // A second budget on the server, so signing in lists the budgets
    // instead of opening one, before each test makes its own.
    await new ConfigurationPage(page).createTestFile();
  } finally {
    await browser.close();
  }
}
