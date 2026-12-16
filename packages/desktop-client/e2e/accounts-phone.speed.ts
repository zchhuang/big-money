import { expect, test } from './fixtures';
import { fillLargeBudget, LARGE_BUDGET_NEEDLE } from './large-budget';
import { ConfigurationPage } from './page-models/configuration-page';
import { median, startRecording, takeRecorded } from './speed-recorder';

// The same as accounts.speed.ts, at the width of a phone.

const COUNT = Number(process.env.E2E_SPEED_TRANSACTIONS) || 50_000;
const OPENS = 5;

test('times the account pages on a phone, on a large budget', async ({
  page,
}) => {
  test.setTimeout(30 * 60_000);
  page.setDefaultTimeout(60_000);
  await startRecording(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await new ConfigurationPage(page).createTestFile();
  const budget = await fillLargeBudget(page, COUNT);
  const lines: string[] = [];

  const list = page.getByLabel('Transaction list');
  const rows = list.getByRole('option');
  // Playwright's own waiting looks again only after half a second; this looks at
  // every frame.
  const shown = (selector: string) =>
    page.waitForFunction(
      wanted => document.querySelector(wanted) !== null,
      selector,
    );
  const ROW = '[aria-label="Transaction list"] [role="option"][data-key]';
  const cdp = await page.context().newCDPSession(page);
  const places = [
    {
      name: 'One account',
      url: `/accounts/${budget.account}`,
      opener: page
        .getByTestId('account-list-item')
        .filter({ hasText: budget.accountName }),
    },
    {
      name: 'All accounts',
      url: '/accounts/all',
      opener: page.getByLabel('View All accounts transactions'),
    },
  ];

  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const settle = () => page.waitForTimeout(rate === 1 ? 1500 : 4000);

    const lists: number[] = [];
    for (let i = 0; i < OPENS; i++) {
      const from = Date.now();
      await page.goto('/accounts');
      await shown('[data-testid="account-balance"]');
      lists.push(Date.now() - from);
      await settle();
    }
    lines.push(
      `${rate}x | List | open (${lists.join(', ')}) | ${median(lists)}`,
    );
    await takeRecorded(page);

    for (const { name, url, opener } of places) {
      const report = async (what: string, ms: number) => {
        const { tasks } = await takeRecorded(page);
        lines.push(
          `${rate}x | ${name} | ${what} | ${ms} | ${Math.max(0, ...tasks)} | ${tasks.reduce((sum, task) => sum + task, 0)}`,
        );
      };

      const opens: number[] = [];
      for (let i = 0; i < OPENS; i++) {
        const from = Date.now();
        await page.goto(url);
        await shown(ROW);
        opens.push(Date.now() - from);
        await settle();
      }
      await report(`open (${opens.join(', ')})`, median(opens));

      const fromList: number[] = [];
      for (let i = 0; i < OPENS; i++) {
        await page.goto('/accounts');
        await opener.waitFor();
        await settle();
        const from = Date.now();
        await opener.click();
        await shown(ROW);
        fromList.push(Date.now() - from);
        await settle();
      }
      await report(
        `open from the list (${fromList.join(', ')})`,
        median(fromList),
      );

      await list.hover();
      await takeRecorded(page);
      const scrolling = Date.now();
      for (let i = 0; i < 150; i++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(16);
      }
      const scrolled = Date.now() - scrolling;
      const { frames, tasks } = await takeRecorded(page);
      frames.sort((a, b) => a - b);
      lines.push(
        `${rate}x | ${name} | scroll (frames: median ${median(frames)}, 95% ${frames[Math.floor(frames.length * 0.95)]}) | ${scrolled} | ${Math.max(0, ...tasks)} | ${tasks.reduce((sum, task) => sum + task, 0)}`,
      );
      await settle();

      await takeRecorded(page);
      await page.getByPlaceholder(/^Search/).fill(LARGE_BUDGET_NEEDLE);
      const searching = Date.now();
      await expect
        .poll(
          async () => {
            const found = await rows.allTextContents();
            return (
              found.length > 0 &&
              found.every(text => text.includes(LARGE_BUDGET_NEEDLE))
            );
          },
          { intervals: [10], timeout: 60_000 },
        )
        .toBe(true);
      const searched = Date.now() - searching;
      await settle();
      await report('search', searched);
    }
  }

  console.log(
    [
      '',
      'CPU | page | step | ms | longest task | all long tasks',
      ...lines,
      '',
    ].join('\n'),
  );
});
