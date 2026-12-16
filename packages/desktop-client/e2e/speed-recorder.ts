import type { Page } from '@playwright/test';

type Recorded = { tasks: number[]; frames: number[] };

export function median(values: number[]) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/** Records long tasks and the gaps between frames on every page opened next. */
export async function startRecording(page: Page) {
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
}

/** Long tasks and the gaps between frames since the last call. */
export async function takeRecorded(page: Page) {
  return page.evaluate(() => {
    const recorder = window as unknown as { __speed: Recorded };
    const recorded = recorder.__speed;
    recorder.__speed = { tasks: [], frames: [] };
    return recorded;
  });
}
