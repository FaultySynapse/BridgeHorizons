import { expect, type Page, test } from '@playwright/test';
import { drawBridge, drawStrongBridge, press, startDrag } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const type = (page: Page) => page.getByRole('combobox', { name: 'Joint type' });
const cost = (page: Page) => page.getByText(/^Cost /);

/** Presses the view where the bridge rests on the left bank, clear of the end of the member. */
async function pressLeftJoint(page: Page, hasTouch: boolean): Promise<void> {
  const { x, y } = leftJoint(page);
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

function leftJoint(page: Page) {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return { x: 0.15 * width, y: 0.505 * height };
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Of steel on concrete ground, so that its joints start out bolted.
  await drawStrongBridge(page);
  await expect(cost(page)).not.toHaveText('Cost $0');
});

test('chooses a pinned joint, which changes the cost, and undoes it', async ({
  page,
  hasTouch,
}) => {
  await expect(type(page)).toBeHidden();
  const bolted = await cost(page).textContent();
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toHaveValue('bolted');
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  await type(page).selectOption('pinned');
  await expect(hint(page)).toHaveText(/turn about the pin/);
  await expect(cost(page)).not.toHaveText(bolted ?? '');
  await press(page, 'Undo');
  await expect(type(page)).toHaveValue('bolted');
  await expect(cost(page)).toHaveText(bolted ?? '');
});

test('pressing a joint again selects the member under it', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toBeVisible();
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
});

test('dragging the pin is one step to undo', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  await type(page).selectOption('pinned');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // The pin starts in the middle of the joint.
  const { x, y } = leftJoint(page);
  const drag = await startDrag(page, hasTouch, x / width, y / height);
  await drag.to(x / width + 0.04, y / height);
  await drag.lift();
  await expect(type(page)).toHaveValue('pinned');
  await press(page, 'Undo');
  await expect(type(page)).toHaveValue('pinned');
  await press(page, 'Undo');
  await expect(type(page)).toHaveValue('bolted');
});

test('similar materials start out merged, and others cannot be', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  await expect(
    type(page).getByRole('option', { name: 'Merged', includeHidden: true }),
  ).toBeDisabled();
  await page.reload();
  // Of concrete, as the ground is.
  await drawBridge(page);
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toHaveValue('merged');
  await type(page).selectOption('separate');
  await expect(hint(page)).toHaveText(/pass each other/);
});

test('either part of a sliding joint can keep the space they share', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  const other = page.getByRole('button', { name: 'Keep the other' });
  await expect(other).toBeHidden();
  await type(page).selectOption('slide');
  await expect(hint(page)).toHaveText(/slide along the marked edge/);
  // The steel is kept, being stiffer, until the ground is.
  const whole = await cost(page).textContent();
  await press(page, 'Keep the other');
  await expect(cost(page)).not.toHaveText(whole ?? '');
  await press(page, 'Keep the other');
  await expect(cost(page)).toHaveText(whole ?? '');
});
