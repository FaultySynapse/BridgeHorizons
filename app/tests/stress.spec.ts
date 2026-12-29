import { expect, type Page, test } from '@playwright/test';

const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });
const layer = (page: Page, name: string) => layers(page).getByRole('button', { name });

/** Share of the view's pixels that are clearly red, clearly blue, or neither. */
async function strongColours(page: Page): Promise<{ red: boolean; blue: boolean }> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // The middle of the beam. The panels and buttons stay outside it.
  const clip = { x: width * 0.3, y: height * 0.42, width: width * 0.4, height: height * 0.16 };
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
    let red = 0;
    let blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const difference = (pixels[i] ?? 0) - (pixels[i + 2] ?? 0);
      if (difference > 100) red++;
      if (difference < -100) blue++;
    }
    return { red: red > 20, blue: blue > 20 };
  }, png);
}

test('offers no layers when nothing has been analysed', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await expect(layers(page)).toBeHidden();
});

test.describe('with the sample', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?sample=stress');
    await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  });

  test('shows tension and compression until stress is switched off', async ({ page }) => {
    await expect(layers(page)).toContainText('Sample data');
    await expect(layers(page)).toContainText('Compression');
    await expect.poll(() => strongColours(page)).toEqual({ red: true, blue: true });

    await layer(page, 'Stress').click();
    await expect(layers(page)).not.toContainText('Compression', { useInnerText: true });
    await expect.poll(() => strongColours(page)).toEqual({ red: false, blue: false });
  });

  test('shows movement and says how much it is enlarged', async ({ page }) => {
    await expect(layers(page)).not.toContainText('enlarged', { useInnerText: true });
    const before = await page.locator('#viewport').screenshot();
    await layer(page, 'Movement').click();
    await expect(layers(page)).toContainText(/enlarged \d+×/, { useInnerText: true });
    await expect
      .poll(async () => before.equals(await page.locator('#viewport').screenshot()))
      .toBe(false);
  });

  test('hides results once the structure they belong to changes', async ({ page }) => {
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    await page.getByRole('button', { name: 'Draw' }).click();
    await page.mouse.click(width * 0.3, height * 0.65);
    await page.mouse.click(width * 0.7, height * 0.65);
    await expect(layers(page)).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(layers(page)).toBeHidden();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(layers(page)).toBeVisible();
  });
});
