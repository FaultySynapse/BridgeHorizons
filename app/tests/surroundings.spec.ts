import { expect, type Page, test } from '@playwright/test';
import {
  drawStrongBridge,
  press,
  screenshot,
  showStress,
  startWith,
  watchForProblems,
} from './drawing';

// The other tests leave out the surroundings, shadows and reflections, because they take long to
// draw without a graphics card.
test.use({ storageState: { cookies: [], origins: [] } });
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
    context.drawImage(image, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, png);
  return { red, green, blue };
}

/** Grass beside the river, behind the road. */
const grass = async (page: Page) => {
  const { green, blue } = await colourAt(page, 0.06, 0.44);
  return green - blue;
};

test('shows the land, which turns pale while stress is shown', async ({ page }) => {
  test.slow();
  const problems = watchForProblems(page);
  await startWith(page, {});
  await page.goto('./?scenario=first-crossing');
  await slowly.poll(() => grass(page)).toBeGreaterThan(30);
  await drawStrongBridge(page);
  await showStress(page);
  await slowly(page.locator('.layers')).toBeVisible();
  await slowly.poll(() => grass(page)).toBeLessThan(15);
  await press(page, 'Stress');
  await slowly.poll(() => grass(page)).toBeGreaterThan(30);

  // The car has materials of its own.
  await page.keyboard.press('Escape');
  await press(page, 'Test');
  await slowly(page.getByRole('region', { name: 'Playback' })).toBeVisible();
  await screenshot(page);
  expect(problems).toEqual([]);
});
