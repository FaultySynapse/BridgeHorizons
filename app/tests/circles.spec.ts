import { expect, type Page, test } from '@playwright/test';
import {
  choices,
  choose,
  drawThickBridge,
  press,
  settledCost,
  startDrag,
  toggleTool,
} from './drawing';

const hint = (page: Page) => page.locator('.hint');
const cost = (page: Page) => page.getByText(/^Cost /);
const size = (page: Page) => page.locator('output', { hasText: /^Size / });
const type = (page: Page) => page.getByRole('combobox', { name: 'Joint type' });

/** Where the bridge rests on the left bank, as a share of the view. */
const PLACE = { x: 0.15, y: 0.505 };

async function tap(page: Page, hasTouch: boolean): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const [x, y] = [PLACE.x * width, PLACE.y * height];
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test.beforeEach(async ({ page, hasTouch }) => {
  await page.goto('./');
  await drawThickBridge(page);
  await expect(cost(page)).not.toHaveText('Cost $0');
  const without = await settledCost(page);
  await toggleTool(page, 'Shape');
  await expect(hint(page)).toHaveText(/where parts should turn/);
  await expect(page.getByRole('button', { name: 'Done' })).toBeHidden();
  await tap(page, hasTouch);
  // Once it has a price it is drawn, or about to be.
  await expect(cost(page)).not.toHaveText(without);
});

test('one press places a circle, which the bridge and the bank then turn on', async ({
  page,
  hasTouch,
}) => {
  await expect(size(page)).toHaveText('Size 0.5 m');
  // It has no road, profile or curve to choose.
  await expect(page.getByRole('button', { name: 'Road' })).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Curve' })).toBeHidden();
  // The price can be that of the preview, and a press before the circle itself is drawn does nothing.
  await expect(async () => {
    await tap(page, hasTouch);
    await expect(choices(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(choices(page).getByRole('button')).toHaveText([/^Steel circle/, /^Steel member/]);
  // Its joints with both, and that between them.
  await toggleTool(page, 'Joint');
  await tap(page, hasTouch);
  const rows = await choices(page).getByRole('button').allInnerTexts();
  expect(rows).toHaveLength(3);
  expect(rows.filter((row) => row.startsWith('Sliding joint'))).toHaveLength(2);
  expect(rows.filter((row) => row.startsWith('On the circle'))).toHaveLength(1);
  await choose(page, /^Sliding joint/);
  await expect(type(page)).toHaveValue('slide');
  await press(page, 'Undo');
  await expect(size(page)).toBeHidden();
});

test('its size changes in steps, by its buttons and its dot', async ({ page, hasTouch }) => {
  await page.getByRole('button', { name: 'Higher' }).click();
  await expect(size(page)).toHaveText('Size 0.6 m');
  // The view is about 33 m wide, and the dot is 2 m past the side.
  const metre = 1 / 33;
  const dot = PLACE.x + 2.3 * metre;
  const drag = await startDrag(page, hasTouch, dot, PLACE.y);
  await drag.to(dot + metre, PLACE.y);
  // It shows the size while it is dragged.
  await expect(size(page)).toHaveText(/^Size 2\.[3-9] m$/);
  await drag.lift();
  await expect(size(page)).toHaveText(/^Size 2\.[3-9] m$/);
  await press(page, 'Undo');
  await expect(size(page)).toHaveText('Size 0.6 m');
});

test('dragging its centre moves it off the bank', async ({ page, hasTouch }) => {
  const drag = await startDrag(page, hasTouch, PLACE.x, PLACE.y);
  await drag.to(0.5, PLACE.y);
  await drag.lift();
  await page.keyboard.press('Escape');
  // Only the bank and the bridge are left there, and they are bolted again.
  await toggleTool(page, 'Joint');
  await tap(page, hasTouch);
  await expect(type(page)).toHaveValue('bolted');
});
