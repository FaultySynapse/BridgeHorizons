import { expect, test } from '@playwright/test';

test('loads the engine and draws the view', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.goto('./');

  await expect(page.getByText(/^Cost \$\d/)).toBeVisible();
  // The core must stay off the main thread, so that solving never blocks drawing or input.
  expect(page.workers().length).toBeGreaterThan(0);

  // A blank canvas is a single colour. Something drawn on it is not.
  const png = (await page.locator('#viewport').screenshot()).toString('base64');
  const colours = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    // A band across the middle avoids the panels at the top and bottom.
    const { width, height } = image;
    const band = context.getImageData(0, height >> 2, width, height >> 2).data;
    return new Set(new Uint32Array(band.buffer)).size;
  }, png);
  expect(colours).toBeGreaterThan(1);

  expect(problems).toEqual([]);
});
