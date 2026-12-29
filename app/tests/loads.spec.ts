import { expect, type Page, test } from '@playwright/test';
import { draw, drawBridge, press } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });
const removeLoad = (page: Page) => page.getByRole('button', { name: 'Remove load' });
const picture = (page: Page) => page.locator('#viewport').screenshot();

/** The place in pixels, from fractions of the view. */
function place(page: Page, x: number, y: number): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return [x * width, y * height];
}

async function addLoad(page: Page, x: number, y: number): Promise<void> {
  await press(page, 'Add load');
  await expect(hint(page)).toHaveText('Press where the load should stand');
  await page.mouse.click(...place(page, x, y));
}

/** How much movement is enlarged, which is less the further the structure moves. */
async function enlargement(page: Page): Promise<number> {
  const text = await layers(page).innerText();
  return Number(/enlarged ([\d.,]+)×/.exec(text)?.[1]?.replace(',', ''));
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('a load bends the bridge, more so when heavier, until it is removed', async ({ page }) => {
  await drawBridge(page);
  await press(page, 'Check');
  await layers(page).getByRole('button', { name: 'Movement' }).click();
  const alone = await enlargement(page);
  await addLoad(page, 0.5, 0.45);
  await expect(page.getByText('Load 10 t')).toBeVisible();
  for (const mass of [20, 50, 100, 200]) {
    await press(page, 'Heavier');
    await expect(page.getByText(`Load ${mass} t`)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Heavier' })).toBeDisabled();
  await expect.poll(() => enlargement(page)).toBeLessThan(alone);
  await removeLoad(page).click();
  await expect(removeLoad(page)).toBeHidden();
  await expect.poll(() => enlargement(page)).toBe(alone);
});

test('says when a load has nothing under it', async ({ page }) => {
  // From one bank to the middle of the gap.
  await draw(page, 0.07, 0.4, 0.5);
  await press(page, 'Check');
  await addLoad(page, 0.35, 0.4);
  await expect(hint(page)).toHaveText('Drag the load to move it');
  await addLoad(page, 0.6, 0.4);
  await expect(hint(page)).toHaveText(/nothing under it/);
  await expect(layers(page)).toBeVisible();
});

test('loads are only seen in Check, and are still there on return', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Add load' })).toBeHidden();
  await drawBridge(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  // Until the next frame, the points of the member are still drawn.
  await page.waitForTimeout(300);
  const built = await picture(page);
  await press(page, 'Check');
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeVisible();
  await press(page, 'Build');
  await expect(removeLoad(page)).toBeHidden();
  await expect.poll(async () => (await picture(page)).equals(built)).toBe(true);
  await press(page, 'Check');
  await page.mouse.click(...place(page, 0.5, 0.47));
  await expect(removeLoad(page)).toBeVisible();
});

test('only one thing is selected at a time', async ({ page }) => {
  const deleteMember = page.getByRole('button', { name: 'Delete member' });
  await drawBridge(page);
  await press(page, 'Check');
  await expect(deleteMember).toBeVisible();
  await addLoad(page, 0.5, 0.45);
  await expect(removeLoad(page)).toBeVisible();
  await expect(deleteMember).toBeHidden();
  await page.mouse.click(...place(page, 0.25, 0.5));
  await expect(deleteMember).toBeVisible();
  await expect(removeLoad(page)).toBeHidden();
});

test('a load can be dragged along the bridge', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch.');
  await drawBridge(page);
  await press(page, 'Check');
  await layers(page).getByRole('button', { name: 'Movement' }).click();
  await addLoad(page, 0.5, 0.45);
  for (let i = 0; i < 4; i++) await press(page, 'Heavier');
  await expect.poll(() => enlargement(page)).toBeLessThan(100);
  const middle = await enlargement(page);
  await page.mouse.move(...place(page, 0.5, 0.47));
  await page.mouse.down();
  // On the bank it hardly bends the bridge. Results stay on screen all the way.
  await page.mouse.move(...place(page, 0.1, 0.45), { steps: 8 });
  await expect(layers(page)).toBeVisible();
  await expect.poll(() => enlargement(page)).toBeGreaterThan(middle);
  await page.mouse.up();
  await expect(hint(page)).toHaveText('Drag the load to move it');
});
