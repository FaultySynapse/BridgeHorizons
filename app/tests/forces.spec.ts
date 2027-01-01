import { expect, type Page, test } from '@playwright/test';
import {
  drawStrongBridge,
  drawThickBridge,
  openWithTruck,
  press,
  results,
  screenshot,
  showStress,
  toggleTool,
} from './drawing';

/** Below the top of the bridge, and above the buttons, as shares of the view. */
const BELOW: readonly [number, number] = [0.48, 0.6];

/** How many pixels in a band across the view have the colours of the arrows. */
async function arrows(
  page: Page,
  [from, to]: readonly [number, number] = BELOW,
): Promise<{ ground: number; loads: number }> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: 0, y: from * height, width, height: (to - from) * height };
  const png = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    const like = (i: number, [r, g, b]: [number, number, number]) =>
      Math.abs((pixels[i] ?? 0) - r) +
        Math.abs((pixels[i + 1] ?? 0) - g) +
        Math.abs((pixels[i + 2] ?? 0) - b) <
      12;
    const found = { ground: 0, loads: 0 };
    for (let i = 0; i < pixels.length; i += 4) {
      if (like(i, [15, 122, 90])) found.ground++;
      if (like(i, [29, 39, 51])) found.loads++;
    }
    return found;
  }, png);
}

test('the forces layer shows weight and the ground, also in Test', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(results(page)).toBeVisible();
  expect((await arrows(page)).ground).toBe(0);
  await press(page, 'Forces');
  const shown = async () => {
    const { ground, loads } = await arrows(page);
    return ground > 20 && loads > 20;
  };
  await expect.poll(shown).toBe(true);
  // They do not need another layer.
  await press(page, 'Stress');
  await expect.poll(shown).toBe(true);
  await press(page, 'Test');
  await expect(page.getByRole('slider', { name: 'Time' })).toBeVisible();
  await expect.poll(shown).toBe(true);
  await press(page, 'Forces');
  await expect.poll(async () => (await arrows(page)).ground).toBe(0);
});

/**
 * The arrow of a weight hangs below the deck, so any above it belongs to what stands there. The buttons at
 * the top of a phone come down to just above that.
 */
test('each load and each wheel presses with an arrow of its own', async ({ page }) => {
  await openWithTruck(page);
  // Thick, so that it holds. One that gives way takes much longer to work out.
  await drawThickBridge(page);
  await page.keyboard.press('Escape');
  await toggleTool(page, 'Loads');
  await press(page, 'Forces');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.4 * width, 0.5 * height);
  await expect(page.getByRole('button', { name: 'Remove load' })).toBeVisible();
  // The heavier, the longer. The block is another shade.
  for (let i = 0; i < 4; i++) await press(page, 'Heavier');
  const above = async () => (await arrows(page, [0.35, 0.49])).loads;
  await expect.poll(above).toBeGreaterThan(10);
  await press(page, 'Forces');
  await expect.poll(above).toBe(0);

  await press(page, 'Test');
  const timeline = page.getByRole('slider', { name: 'Time' });
  await expect(timeline).toBeVisible();
  await expect.poll(async () => Number(await timeline.getAttribute('max'))).toBeGreaterThan(6);
  await press(page, 'Pause');
  await timeline.fill('5.5');
  const without = await above();
  await press(page, 'Forces');
  await expect.poll(async () => (await above()) - without).toBeGreaterThan(10);
});
