import type { Locator, Page } from '@playwright/test';

/** Drags a row's grip to just above another row, as a mouse does. */
export async function dragAbove(page: Page, grip: Locator, target: Locator) {
  // Its row shows the grip; both rows have to be in view.
  await target.scrollIntoViewIfNeeded();
  await grip.hover();
  const from = await grip.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error('The rows are not on the page');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 2, to.y + 3, { steps: 8 });
  await page.getByTestId('drop-line').waitFor();
  await page.mouse.up();
}
