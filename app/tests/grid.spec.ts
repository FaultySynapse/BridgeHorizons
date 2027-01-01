import { expect, type Page, test } from '@playwright/test';
import { dragMouse, drawn, drawStrongBridge, press, screenshot, toggleTool } from './drawing';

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

/** Where the newest member of the saved design begins. */
const newestStart = (page: Page) =>
  page.evaluate(() => {
    const saved = localStorage.getItem('bridge-horizons.design.1.first-crossing');
    return JSON.parse(saved ?? '{"members":[]}').members.at(-1)?.stations[0]?.position ?? null;
  });

/** Turns the wheel by one notch. Playwright cannot do so in WebKit for phones. */
const zoomIn = (page: Page) =>
  page.locator('#viewport').evaluate((view) => {
    const at = { clientX: 0.5 * view.clientWidth, clientY: 0.4 * view.clientHeight };
    view.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY: -100, cancelable: true }));
  });

test('the grid gets finer while zooming in, until the player fixes it', async ({ page }) => {
  await page.goto('./');
  const grid = page.locator('.grid-picker');
  const picker = page.getByRole('combobox', { name: 'Grid' });
  await expect(grid.locator('.now')).toHaveText('1 m');
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.4, 0.4], [0.6, 0.4]);
  await expect.poll(() => newestStart(page)).not.toBeNull();
  const coarse = await newestStart(page);
  expect([coarse.x % 1, coarse.y % 1].map(Math.abs)).toEqual([0, 0]);

  for (const step of ['0.5 m', '0.25 m', '0.05 m']) {
    await expect
      .poll(
        async () => {
          await zoomIn(page);
          return grid.locator('.now').textContent();
        },
        { intervals: [50] },
      )
      .toBe(step);
  }
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.437, 0.613], [0.673, 0.613]);
  await expect.poll(() => newestStart(page)).not.toEqual(coarse);
  const { x, y } = await newestStart(page);
  for (const at of [x, y]) expect(at * 20).toBeCloseTo(Math.round(at * 20), 6);
  expect([x, y].some((at) => Math.abs(at * 4 - Math.round(at * 4)) > 0.01)).toBe(true);

  await picker.selectOption('0.5 m');
  await expect(grid.locator('.now')).toBeHidden();
  await press(page, 'Fit');
  await drawn(page);
  await page.reload();
  await expect(picker.locator('option:checked')).toHaveText('0.5 m');
  await picker.selectOption('Auto');
  await expect(grid.locator('.now')).toHaveText('1 m');
  await press(page, 'Test');
  await expect(picker).toBeHidden();
});

test('a level from before the player can bend members has no button for the grid', async ({
  page,
}) => {
  await page.goto('./?scenario=plank');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await expect(page.locator('.grid-picker')).toBeHidden();
  // One that the player fixed elsewhere still counts here, so there has to be a way back.
  await page.evaluate(() => localStorage.setItem('bridge-horizons.grid.1', '0.25'));
  await page.reload();
  await expect(page.locator('.grid-picker')).toContainText('0.25 m');
  await expect(page.getByRole('combobox', { name: 'Grid' })).toBeVisible();
});
