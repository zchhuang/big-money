import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { fillLargeBudget, LARGE_BUDGET_NEEDLE } from './large-budget';
import { ConfigurationPage } from './page-models/configuration-page';

// Times the account pages on a large budget and prints a table. It is not part
// of the test suite, and passes whatever the times are: see README.md.

const COUNT = Number(process.env.E2E_SPEED_TRANSACTIONS) || 50_000;
const OPENS = 5;

type Recorded = { tasks: number[]; frames: number[] };

function median(values: number[]) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/** Long tasks and the gaps between frames since the last call. */
async function takeRecorded(page: Page) {
  return page.evaluate(() => {
    const recorder = window as unknown as { __speed: Recorded };
    const recorded = recorder.__speed;
    recorder.__speed = { tasks: [], frames: [] };
    return recorded;
  });
}

test('times the account pages on a large budget', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  page.setDefaultTimeout(60_000);
  await page.addInitScript(() => {
    const recorder = window as unknown as { __speed: Recorded };
    recorder.__speed = { tasks: [], frames: [] };
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        recorder.__speed.tasks.push(Math.round(entry.duration));
      }
    }).observe({ type: 'longtask', buffered: true });
    let last = performance.now();
    const onFrame = (now: number) => {
      recorder.__speed.frames.push(Math.round(now - last));
      last = now;
      requestAnimationFrame(onFrame);
    };
    requestAnimationFrame(onFrame);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await new ConfigurationPage(page).createTestFile();

  const started = Date.now();
  const budget = await fillLargeBudget(page, COUNT);
  const lines = [
    `${budget.added} transactions added in ${Math.round((Date.now() - started) / 1000)} s`,
  ];

  const rows = page.getByTestId('transaction-table').getByTestId('row');
  const cdp = await page.context().newCDPSession(page);
  const places = [
    { name: 'One account', url: `/accounts/${budget.account}` },
    { name: 'All accounts', url: '/accounts' },
  ];

  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const settle = () => page.waitForTimeout(rate === 1 ? 1500 : 4000);

    for (const { name, url } of places) {
      const report = async (what: string, ms: number | null) => {
        const { tasks } = await takeRecorded(page);
        lines.push(
          `${rate}x | ${name} | ${what} | ${ms ?? ''} | ${tasks.length ? Math.max(...tasks) : 0} | ${tasks.reduce((sum, task) => sum + task, 0)}`,
        );
      };

      const opens: number[] = [];
      for (let i = 0; i < OPENS; i++) {
        const from = Date.now();
        await page.goto(url);
        await rows.first().waitFor();
        opens.push(Date.now() - from);
        await settle();
      }
      await report(`open (${opens.join(', ')})`, median(opens));

      const returns: number[] = [];
      for (let i = 0; i < OPENS; i++) {
        await page
          .getByTestId('app-navigation')
          .getByRole('link', { name: 'Budget' })
          .click();
        await rows.first().waitFor({ state: 'detached' });
        await settle();
        const from = Date.now();
        await page.goBack();
        await rows.first().waitFor();
        returns.push(Date.now() - from);
        await settle();
      }
      await report(
        `come back from Budget (${returns.join(', ')})`,
        median(returns),
      );

      const editNote = async (what: string) => {
        // A row that the fill added: the first
        // rows can be expected payments, which have no fields to edit.
        const before = await rows
          .filter({ hasText: /load \d+/ })
          .first()
          .getByTestId('notes')
          .innerText();
        const note = rows
          .filter({ hasText: new RegExp(`${before}(?!\\d)`) })
          .getByTestId('notes');
        await note.click();
        // Opening the field selects its text.
        await page.keyboard.type(`${before} edited`);
        await settle();
        await takeRecorded(page);
        const from = Date.now();
        await page.keyboard.press('Enter');
        await expect(note).toHaveText(`${before} edited`);
        const ms = Date.now() - from;
        await settle();
        await report(what, ms);
        await page.keyboard.press('Escape');
        await settle();
      };
      await editNote('edit a note');

      await rows.nth(5).hover();
      await takeRecorded(page);
      const scrolling = Date.now();
      for (let i = 0; i < 150; i++) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(16);
      }
      const scrolled = Date.now() - scrolling;
      const { frames, tasks } = await takeRecorded(page);
      frames.sort((a, b) => a - b);
      // Read off the table: a row can be recycled while it is asked.
      const reached = await page
        .getByTestId('transaction-table')
        .evaluate(table =>
          Math.round(
            Math.max(
              ...[...table.querySelectorAll('*')].map(node => node.scrollTop),
            ),
          ),
        );
      lines.push(
        `${rate}x | ${name} | scroll to ${reached} px (frames: median ${median(frames)}, 95% ${frames[Math.floor(frames.length * 0.95)]}) | ${scrolled} | ${Math.max(0, ...tasks)} | ${tasks.reduce((sum, task) => sum + task, 0)}`,
      );
      await settle();
      await editNote('edit a note, scrolled down');

      await page.getByPlaceholder('Search').fill(LARGE_BUDGET_NEEDLE);
      const searching = Date.now();
      await expect
        .poll(
          async () => {
            const notes = await rows.getByTestId('notes').allTextContents();
            return (
              notes.length > 0 &&
              notes.every(note => note.includes(LARGE_BUDGET_NEEDLE))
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
