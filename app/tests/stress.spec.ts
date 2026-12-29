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

/** The colour at a place in the view, given as fractions of it: red, green and blue. */
async function colourAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: Math.round(x * width), y: Math.round(y * height), width: 2, height: 2 };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  }, png);
}

/**
 * Whether anything near a place glows red. Looks a little above and below it, because members snap
 * to the grid and are only a few pixels high on a phone.
 */
async function glows(page: Page, x: number, y: number): Promise<boolean> {
  const { height } = page.viewportSize() ?? { height: 0 };
  for (let offset = -12; offset <= 12; offset += 4) {
    const [r, , b] = await colourAt(page, x, y + offset / height);
    if (r - b > 40) return true;
  }
  return false;
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** Draws a level member between two places, given as fractions of the view, and lets go of it. */
async function draw(page: Page, from: number, to: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await press(page, 'Draw');
  for (const x of [from, to]) await page.mouse.click(x * width, y * height);
  await press(page, 'Done');
}

/** A concrete beam across the gap, which its own weight bends more than concrete can take. */
const bridge = (page: Page) => draw(page, 0.07, 0.93, 0.5);

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('shows the ground on both sides from the start', async ({ page }) => {
  // The sky and grid are bluest. The ground is greener.
  for (const x of [0.12, 0.88]) {
    await expect
      .poll(async () => {
        const [, g, b] = await colourAt(page, x, 0.53);
        return g > b;
      })
      .toBe(true);
  }
});

test('shows no simulation while building', async ({ page }) => {
  await bridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect(layers(page)).toBeHidden();
  // Not even the solver is loaded.
  expect(page.workers().filter((worker) => worker.url().includes('analysis'))).toHaveLength(0);
});

test('shows stress under own weight until it is switched off', async ({ page }) => {
  await bridge(page);
  await press(page, 'Own weight');
  await expect(layers(page)).toContainText('Compression');
  await expect.poll(async () => (await seen(page)).red).toBe(true);

  await layer(page, 'Stress').click();
  await expect(layers(page)).not.toContainText('Compression', { useInnerText: true });
  await expect.poll(async () => (await seen(page)).red).toBe(false);

  await press(page, 'Own weight');
  await expect(layers(page)).toBeHidden();
});

test('shows movement and says how much it is enlarged', async ({ page }) => {
  await bridge(page);
  await press(page, 'Own weight');
  await expect(layers(page)).toBeVisible();
  await expect(layers(page)).not.toContainText('enlarged', { useInnerText: true });
  await expect.poll(async () => (await seen(page)).red).toBe(true);
  const before = (await look(page)).lowestRed;
  await layer(page, 'Movement').click();
  await expect(layers(page)).toContainText(/enlarged \d+×/, { useInnerText: true });
  // The middle of the beam sags.
  await expect.poll(async () => (await look(page)).lowestRed).toBeGreaterThan(before + 0.05);
});

test('follows edits, and says when a member is loose', async ({ page }) => {
  await bridge(page);
  await press(page, 'Own weight');
  await expect(layers(page)).toBeVisible();
  // Clear of the beam, and of the panel on a phone.
  await draw(page, 0.3, 0.7, 0.35);
  await expect(page.locator('.hint')).toHaveText(/nothing holds member 2/);
  await expect(layers(page)).toBeHidden();
  await expect.poll(() => glows(page, 0.52, 0.35)).toBe(true);
  expect(await glows(page, 0.52, 0.5)).toBe(false);
  await press(page, 'Undo');
  await press(page, 'Cancel');
  await expect(layers(page)).toBeVisible();
});

test('keeps saying why an edit was undone while results arrive', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch.');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await press(page, 'Draw');
  for (const [x, y] of [
    [0.07, 0.5],
    [0.93, 0.5],
    [0.93, 0.3],
    [0.5, 0.3],
  ] as const) {
    await page.mouse.click(x * width, y * height);
  }
  await press(page, 'Done');
  await press(page, 'Own weight');
  await expect(layers(page)).toBeVisible();
  // The free end goes through the lower part of the same member.
  await page.mouse.move(width * 0.5, height * 0.3);
  await page.mouse.down();
  await page.mouse.move(width * 0.5, height * 0.65, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.hint')).toHaveText(/cross or touch itself/);
  await expect(layers(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.hint')).toHaveText(/cross or touch itself/);
});

test('hides results while a point is dragged', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch.');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await bridge(page);
  await press(page, 'Own weight');
  await expect(layers(page)).toBeVisible();
  await page.mouse.move(width * 0.915, height / 2);
  await page.mouse.down();
  await page.mouse.move(width * 0.7, height / 2, { steps: 4 });
  await expect(layers(page)).toBeHidden();
  // Back where it began, nothing has changed.
  await page.mouse.move(width * 0.915, height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(layers(page)).toBeVisible();
});
