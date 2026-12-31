import { expect, type Page, test } from '@playwright/test';
import { activeTool, draw, drawBridge, press, screenshot, toggleTool } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });
const removeLoad = (page: Page) => page.getByRole('button', { name: 'Remove load' });
/** The middle of the view, because the edges of the panels do not always come out the same. */
function picture(page: Page) {
  const [x, y] = place(page, 0.1, 0.35);
  const [width, height] = place(page, 0.8, 0.25);
  return screenshot(page, { clip: { x, y, width, height } });
}

/** The place in pixels, from fractions of the view. */
function place(page: Page, x: number, y: number): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return [x * width, y * height];
}

/** With the load tool. */
async function addLoad(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.click(...place(page, x, y));
}

/** How much movement is enlarged. */
async function enlargement(page: Page): Promise<number> {
  const note = layers(page).getByText(/enlarged/);
  await expect(note).toBeVisible();
  return Number((await note.innerText()).replace(/\D/g, ''));
}

/** How far down the picture the middle of the bridge reaches, as a share of the view. */
async function sag(page: Page): Promise<number> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const top = Math.round(height * 0.44);
  // Beside the load, and above the panels.
  const clip = { x: Math.round(width * 0.44), y: top, width: 1, height: Math.round(height * 0.2) };
  const png = (await screenshot(page, { clip })).toString('base64');
  const lowest = await page.evaluate(async (data) => {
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
    let found = 0;
    for (let y = 0; y < image.height; y++) {
      const i = 4 * y * image.width;
      // The underside is pulled, so it is red. The sky and grid are bluest.
      if ((pixels[i] ?? 0) - (pixels[i + 2] ?? 0) > 30) found = y / image.height;
    }
    return found;
  }, png);
  return (top + lowest * clip.height) / height;
}

/** Where the bridge comes to rest. It takes a moment to bend. */
async function restingSag(page: Page): Promise<number> {
  let last = await sag(page);
  await expect
    .poll(
      async () => {
        await page.waitForTimeout(300);
        const previous = last;
        last = await sag(page);
        return last - previous;
      },
      { message: 'the bridge stops bending' },
    )
    .toBe(0);
  return last;
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('a load bends the bridge, more so when heavier, until it is removed', async ({ page }) => {
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await layers(page).getByRole('button', { name: 'Movement' }).click();
  await expect.poll(() => sag(page)).toBeGreaterThan(0.45);
  // Until it has finished bending.
  await page.waitForTimeout(800);
  const scale = await enlargement(page);
  const alone = await sag(page);
  await addLoad(page, 0.5, 0.45);
  await expect(page.getByText('Load 10 t')).toBeVisible();
  let last = alone;
  for (const mass of [20, 50, 100, 200]) {
    await press(page, 'Heavier');
    await expect(page.getByText(`Load ${mass} t`)).toBeVisible();
    if (mass < 50) continue;
    const before = last;
    await expect.poll(() => sag(page)).toBeGreaterThan(before);
    // Drawn to the same scale, or a heavier load could look lighter.
    expect(await enlargement(page)).toBe(scale);
    last = await sag(page);
  }
  await expect(page.getByRole('button', { name: 'Heavier' })).toBeDisabled();
  await removeLoad(page).click();
  await expect(removeLoad(page)).toBeHidden();
  await expect.poll(() => sag(page)).toBeCloseTo(alone, 3);
});

test('says when a load has nothing under it', async ({ page }) => {
  // From one bank to the middle of the gap.
  await draw(page, 0.07, 0.4, 0.5);
  await toggleTool(page, 'Loads');
  await expect(hint(page)).toHaveText('Press where a load should stand');
  await addLoad(page, 0.35, 0.4);
  await expect(hint(page)).toHaveText('Drag the load, or press to add another');
  await addLoad(page, 0.6, 0.4);
  await expect(hint(page)).toHaveText(/Nothing under a load/);
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
});

test('loads go with the stress, and are still there on return', async ({ page }) => {
  await drawBridge(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  // Until the next frame, the points of the member are still drawn.
  await page.waitForTimeout(300);
  const built = await picture(page);
  await toggleTool(page, 'Loads');
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeVisible();
  await press(page, 'Close layers');
  await expect(removeLoad(page)).toBeHidden();
  await expect.poll(async () => (await picture(page)).equals(built)).toBe(true);
  await toggleTool(page, 'Loads');
  await page.mouse.click(...place(page, 0.5, 0.47));
  await expect(removeLoad(page)).toBeVisible();
});

test('only one thing is selected at a time', async ({ page }) => {
  const deleteMember = page.getByRole('button', { name: 'Delete member' });
  await drawBridge(page);
  await expect(deleteMember).toBeVisible();
  await toggleTool(page, 'Loads');
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeVisible();
  await expect(deleteMember).toBeHidden();
  await toggleTool(page, 'Loads');
  await expect(removeLoad(page)).toBeHidden();
  await page.mouse.click(...place(page, 0.25, 0.5));
  await expect(deleteMember).toBeVisible();
  await expect(removeLoad(page)).toBeHidden();
});

test('a load can be dragged along the bridge', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch.');
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await layers(page).getByRole('button', { name: 'Movement' }).click();
  await addLoad(page, 0.5, 0.45);
  for (let i = 0; i < 4; i++) await press(page, 'Heavier');
  await expect(page.getByText('Load 200 t')).toBeVisible();
  await page.waitForTimeout(300);
  const middle = await sag(page);
  await page.mouse.move(...place(page, 0.5, 0.47));
  await page.mouse.down();
  // On the bank it hardly bends the bridge. Results stay on screen all the way.
  await page.mouse.move(...place(page, 0.1, 0.45), { steps: 8 });
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  await expect.poll(() => sag(page)).toBeLessThan(middle - 0.01);
  await page.mouse.up();
  await expect(hint(page)).toHaveText('Drag the load, or press to add another');
});

test('a load is left with nothing under it when its member is deleted', async ({ page }) => {
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await addLoad(page, 0.5, 0.45);
  await toggleTool(page, 'Loads');
  await page.mouse.click(...place(page, 0.25, 0.5));
  await press(page, 'Delete member');
  await expect(hint(page)).toHaveText(/Nothing under a load/);
  await press(page, 'Undo');
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  await expect(hint(page)).not.toHaveText(/Nothing under a load/);
});

test('stress and deflection go down as a member gets thicker, with the load still on it', async ({
  page,
}) => {
  // The flow that v described.
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await addLoad(page, 0.5, 0.45);
  for (let i = 0; i < 2; i++) await press(page, 'Heavier');
  await layers(page).getByRole('button', { name: 'Movement' }).click();
  const scale = await enlargement(page);
  await toggleTool(page, 'Loads');
  // The middle of the bridge, where it is drawn now.
  await expect.poll(() => sag(page)).toBeGreaterThan(0.5);
  const before = await restingSag(page);
  await page.mouse.click(...place(page, 0.44, before));
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  const reading = page.locator('.reading:not(.held)');
  await expect(reading).toHaveText(/% tension/);
  const share = Number.parseInt(await reading.innerText(), 10);
  // Results stay on screen all the way.
  await page.evaluate(() => {
    const panel = document.querySelector('.layers');
    const watch = () => {
      if (panel?.matches('.empty, [hidden]')) document.body.dataset.gap = 'yes';
    };
    if (panel) new MutationObserver(watch).observe(panel, { attributes: true });
  });
  for (let i = 0; i < 4; i++) await press(page, 'Higher');
  await expect(page.getByText('Height 2 m')).toBeVisible();
  await expect.poll(() => sag(page)).toBeLessThan(before - 0.003);
  expect(await enlargement(page)).toBe(scale);
  expect(await page.locator('body').getAttribute('data-gap')).toBeNull();
  await expect(reading).toBeHidden();
  // The same place takes less now.
  await page.mouse.click(...place(page, 0.44, await sag(page)));
  await expect(reading).toBeVisible();
  await expect(reading).toHaveText(/% tension/);
  expect(Number.parseInt(await reading.innerText(), 10)).toBeLessThan(share);
});

test('movement is enlarged as suits the bridge when it is switched on again', async ({ page }) => {
  const movement = layers(page).getByRole('button', { name: 'Movement' });
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await movement.click();
  const scale = await enlargement(page);
  await toggleTool(page, 'Loads');
  await page.mouse.click(...place(page, 0.25, 0.5));
  for (let i = 0; i < 3; i++) await press(page, 'Lower');
  await expect(page.getByText('Height 0.25 m')).toBeVisible();
  await page.waitForTimeout(500);
  await movement.click();
  await movement.click();
  await expect.poll(() => enlargement(page)).toBeLessThan(scale);
});

test('without the load tool, presses leave loads alone', async ({ page }) => {
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeVisible();
  await toggleTool(page, 'Joint');
  await expect(removeLoad(page)).toBeHidden();
  await page.mouse.click(...place(page, 0.5, 0.47));
  await expect(hint(page)).toHaveText(/Press a joint/);
  await expect(removeLoad(page)).toBeHidden();
  await toggleTool(page, 'Joint');
  await page.mouse.click(...place(page, 0.5, 0.47));
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expect(removeLoad(page)).toBeHidden();
  await toggleTool(page, 'Loads');
  await page.mouse.click(...place(page, 0.5, 0.47));
  await expect(removeLoad(page)).toBeVisible();
});

test('asks for something to stand on before anything is built', async ({ page }) => {
  await toggleTool(page, 'Loads');
  await expect(hint(page)).toHaveText('Build something first, to put loads on');
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeHidden();
  // Results that are still to come can be put away too.
  await toggleTool(page, 'Loads');
  await press(page, 'Close layers');
  await expect(layers(page)).toBeHidden();
  await drawBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect(layers(page)).toBeHidden();
});

test('Delete removes the load, and Escape puts the tool down', async ({ page }) => {
  await drawBridge(page);
  await toggleTool(page, 'Loads');
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(removeLoad(page)).toBeHidden();
  await expect(hint(page)).toHaveText('Press where a load should stand');
  await page.keyboard.press('Escape');
  await expect(activeTool(page)).toBeHidden();
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
});
