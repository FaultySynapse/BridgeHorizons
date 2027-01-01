import { expect, type Page, test } from '@playwright/test';
import {
  drawBridge,
  drawStrongBridge,
  press,
  results,
  screenshot,
  showStress,
  startWith,
  watchForProblems,
} from './drawing';

// The other tests leave out the surroundings, shadows and reflections, because they take long to
// draw without a graphics card.
test.use({
  storageState: { cookies: [], origins: [] },
  // What moves around the bridge would keep the view from ever being finished.
  contextOptions: { reducedMotion: 'reduce' },
});
const slowly = expect.configure({ timeout: 30_000 });

/** The average colour of a patch at a fraction of the view. */
async function colourAt(page: Page, x: number, y: number) {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: x * width - 8, y: y * height - 8, width: 16, height: 16 };
  const png = (await screenshot(page, { clip })).toString('base64');
  const [red = 0, green = 0, blue = 0] = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    // Shrinking the picture to a point would leave it to the browser which pixels count.
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    const sums = [0, 0, 0];
    for (const [index, value] of pixels.entries()) {
      if (index % 4 < 3) sums[index % 4] = (sums[index % 4] ?? 0) + value;
    }
    return sums.map((sum) => sum / (image.width * image.height));
  }, png);
  return { red, green, blue };
}

/** How much redder than grey the land is beside the gap, behind the road and clear of plants. */
const sand = async (page: Page) => {
  const { red, blue } = await colourAt(page, 0.06, 0.42);
  return red - blue;
};

test('shows the land, which turns pale while stress is shown', async ({ page }) => {
  test.slow();
  const problems = watchForProblems(page);
  await startWith(page, {});
  await page.goto('./?scenario=step-up');
  await slowly.poll(() => sand(page)).toBeGreaterThan(30);
  await drawBridge(page);
  await showStress(page);
  await slowly(page.locator('.layers')).toBeVisible();
  await slowly.poll(() => sand(page)).toBeLessThan(15);
  await press(page, 'Stress');
  await slowly.poll(() => sand(page)).toBeGreaterThan(30);

  // The truck has materials of its own.
  await page.keyboard.press('Escape');
  await press(page, 'Test');
  await slowly(page.getByRole('region', { name: 'Playback' })).toBeVisible();
  await screenshot(page);
  expect(problems).toEqual([]);
});

test('things move around the bridge, unless the player asked for stillness', async ({ page }) => {
  test.slow();
  await startWith(page, {});
  await page.goto('./?scenario=first-crossing');
  // Grey paving, where there would be sky.
  await slowly.poll(async () => Math.abs(await sand(page))).toBeLessThan(8);
  // The river, which is not seen in full from the first moment.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: 0.4 * width, y: 0.55 * height, width: 0.2 * width, height: 0.05 * height };
  const water = async () => (await screenshot(page, { clip })).toString('base64');
  let still = '';
  // Twice the same in a row.
  await slowly
    .poll(async () => {
      const before = still;
      still = await water();
      return still === before;
    })
    .toBe(true);
  await page.waitForTimeout(500);
  expect(await water()).toBe(still);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await slowly.poll(water).not.toBe(still);

  // Nothing else asks for attention while colours stand for values.
  await drawStrongBridge(page);
  await showStress(page);
  await slowly(results(page)).toBeVisible();
  await slowly
    .poll(async () => {
      const before = still;
      still = await water();
      return still === before;
    })
    .toBe(true);
});
