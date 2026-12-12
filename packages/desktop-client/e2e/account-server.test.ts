import type { BrowserContext, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { AccountAuthPage } from './page-models/account-auth-page';
import { ConfigurationPage } from './page-models/configuration-page';

// A server this run never starts: a stored address from Actual's old server
// screen, or from a build that set another one.
const FOREIGN_SERVER = 'http://127.0.0.1:9';

/**
 * Edits what the app's backend keeps in the browser (IndexedDB `actual`,
 * store `asyncStorage`), as an older version of the app could have left it.
 */
async function editStoredState(
  page: Page,
  changes: { set?: Record<string, unknown>; remove?: string[] },
) {
  await page.evaluate(
    ({ set = {}, remove = [] }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('actual');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('asyncStorage', 'readwrite');
          const store = tx.objectStore('asyncStorage');
          for (const [key, value] of Object.entries(set)) {
            store.put(value, key);
          }
          for (const key of remove) {
            store.delete(key);
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    changes,
  );
}

/** Reads one value the app's backend keeps in the browser. */
async function readStoredValue(page: Page, key: string) {
  return page.evaluate(
    key =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('actual');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db
            .transaction('asyncStorage', 'readonly')
            .objectStore('asyncStorage')
            .get(key);
          req.onsuccess = () => {
            db.close();
            resolve(req.result);
          };
          req.onerror = () => reject(req.error);
        };
      }),
    key,
  );
}

/** Every request the page and its workers send to this host. */
function recordRequestsTo(context: BrowserContext, origin: string) {
  const urls: string[] = [];
  context.on('request', request => {
    if (request.url().startsWith(origin)) {
      urls.push(request.url());
    }
  });
  return urls;
}

test.describe('The account server', () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext();
    page = await context.newPage();
    await page.goto('/');
  });

  test.afterEach(async () => {
    await context?.close();
  });

  test('a signed-in browser that stored another server talks only to this one', async () => {
    await new ConfigurationPage(page).signIn();
    const oldToken = await readStoredValue(page, 'user-token');
    expect(oldToken).toEqual(expect.any(String));
    await editStoredState(page, { set: { 'server-url': FOREIGN_SERVER } });
    const foreign = recordRequestsTo(context, FOREIGN_SERVER);
    const toThisServer = recordRequestsTo(context, new URL(page.url()).origin);
    const sentOldToken: string[] = [];
    context.on('request', request => {
      const carried = [
        request.url(),
        ...Object.values(request.headers()),
        request.postData() ?? '',
      ];
      if (carried.some(part => part.includes(String(oldToken)))) {
        sentOldToken.push(request.url());
      }
    });

    await page.reload();

    // The session belonged to the other server, so it is dropped unsent.
    await expect(new AccountAuthPage(page).logInHeading).toBeVisible({
      timeout: 60_000,
    });
    // The backend's requests are recorded: it asked this server whether it
    // has accounts. Without that, the checks below would pass on nothing.
    expect(
      toThisServer.some(url => url.endsWith('/account/needs-bootstrap')),
    ).toBe(true);
    expect(foreign).toEqual([]);
    expect(sentOldToken).toEqual([]);
    expect(await readStoredValue(page, 'user-token')).toBeUndefined();
  });

  test('a browser left budgeting without a server gets Log in', async () => {
    await new ConfigurationPage(page).signIn();
    // Actual's "Don't use a server" (and the old local mode) stored no
    // server and this flag.
    await editStoredState(page, {
      set: { 'did-bootstrap': true },
      remove: ['server-url', 'user-token'],
    });

    await page.reload();

    await expect(new AccountAuthPage(page).logInHeading).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByTestId('budget-name')).toHaveCount(0);
  });
});
