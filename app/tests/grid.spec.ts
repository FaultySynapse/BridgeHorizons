import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press, screenshot } from './drawing';

/** How many colours there are in the open air beside the middle of the view. */
async function shades(page: Page): Promise<number> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: 0.7 * width, y: 0.28 * height, width: 0.25 * width, height: 0.1 * height };
  const png = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    return new Set(new Uint32Array(pixels.buffer)).size;
  }, png);
}

test('shows the grid while the design can change, and hides it in Test', async ({ page }) => {
  await page.goto('./');
  await drawStrongBridge(page);
  await expect.poll(() => shades(page)).toBeGreaterThan(1);
  await press(page, 'Test');
  await expect.poll(() => shades(page)).toBe(1);
  await press(page, 'Design');
  await expect.poll(() => shades(page)).toBeGreaterThan(1);
});
