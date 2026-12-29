import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press } from './drawing';

/** How many pixels of the view have the colour of the ground's arrows, and of those of loads. */
async function arrows(page: Page): Promise<{ ground: number; loads: number }> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // Below the top of the bridge, and above the buttons.
  const clip = { x: 0, y: height * 0.48, width, height: height * 0.12 };
  const png = (await page.screenshot({ clip })).toString('base64');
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

test('the forces layer shows weight and the ground in Check and in Test', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  await page.keyboard.press('Escape');
  await press(page, 'Check');
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();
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
