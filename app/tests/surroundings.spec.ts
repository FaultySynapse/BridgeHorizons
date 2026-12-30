import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press } from './drawing';

// The other tests leave out the surroundings, shadows and reflections, because they take long to draw
// without a graphics card.
test.use({ storageState: { cookies: [], origins: [] } });

/** The average colour of a patch at a fraction of the view. */
async function colourAt(page: Page, x: number, y: number) {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: x * width - 8, y: y * height - 8, width: 16, height: 16 };
  const png = (await page.screenshot({ clip })).toString('base64');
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
  await page.goto('./');
  // Working out the reflections takes seconds without a graphics card.
  await expect.poll(() => grass(page), { timeout: 30_000 }).toBeGreaterThan(30);
  await drawStrongBridge(page);
  await press(page, 'Check');
  await expect(page.locator('.layers')).toBeVisible();
  await expect.poll(() => grass(page)).toBeLessThan(15);
  await press(page, 'Stress');
  await expect.poll(() => grass(page)).toBeGreaterThan(30);
});
