import { expect, type Page, test } from '@playwright/test';

const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });
const layer = (page: Page, name: string) => layers(page).getByRole('button', { name });

interface Seen {
  red: boolean;
  blue: boolean;
  /** Dark enough to be an overload stripe. */
  stripes: boolean;
}

/** Which strong colours the beam has, and how far down the picture the lowest red is. */
async function look(page: Page): Promise<{ seen: Seen; lowestRed: number }> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // The middle of the beam. The panels and buttons stay outside it.
  const clip = { x: width * 0.3, y: height * 0.42, width: width * 0.4, height: height * 0.22 };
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
    let dark = 0;
    let lowestRed = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r = 0, g = 0, b = 0] = pixels.subarray(i, i + 3);
      if (r - b > 100) {
        red++;
        lowestRed = Math.floor(i / 4 / image.width) / image.height;
      }
      if (b - r > 100) blue++;
      if (r + g + b < 150) dark++;
    }
    return { seen: { red: red > 20, blue: blue > 20, stripes: dark > 20 }, lowestRed };
  }, png);
}

const seen = async (page: Page) => (await look(page)).seen;

test('offers no layers when nothing has been analysed', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(layers(page)).toBeHidden();
});

test.describe('with the sample', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('./?sample=stress');
    await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
    await page.getByRole('button', { name: 'Check' }).click();
  });

  test('shows tension, compression and overload until stress is switched off', async ({ page }) => {
    await expect(layers(page)).toContainText('Sample data');
    await expect(layers(page)).toContainText('Compression');
    await expect.poll(() => seen(page)).toEqual({ red: true, blue: true, stripes: true });

    await layer(page, 'Stress').click();
    await expect(layers(page)).not.toContainText('Compression', { useInnerText: true });
    await expect.poll(() => seen(page)).toEqual({ red: false, blue: false, stripes: false });
  });

  test('shows movement and says how much it is enlarged', async ({ page }) => {
    await expect(layers(page)).not.toContainText('enlarged', { useInnerText: true });
    await expect.poll(async () => (await seen(page)).red).toBe(true);
    const before = (await look(page)).lowestRed;
    await layer(page, 'Movement').click();
    await expect(layers(page)).toContainText(/enlarged \d+×/, { useInnerText: true });
    // The middle of the beam sags.
    await expect.poll(async () => (await look(page)).lowestRed).toBeGreaterThan(before + 0.05);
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

  test('hides results while a point is dragged', async ({ page, hasTouch }) => {
    test.skip(hasTouch, 'Playwright cannot drag by touch.');
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    await page.mouse.click(width / 2, height / 2);
    await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
    // The right end of the sample beam, in the view that the game starts with.
    await page.mouse.move(width * 0.847, height / 2);
    await page.mouse.down();
    await page.mouse.move(width * 0.7, height / 2, { steps: 4 });
    await expect(layers(page)).toBeHidden();
    // Back where it began, nothing has changed.
    await page.mouse.move(width * 0.847, height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(layers(page)).toBeVisible();
  });
});
