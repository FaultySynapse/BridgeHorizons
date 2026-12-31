import { expect, type Page, test } from '@playwright/test';
import {
  choices,
  drawBridge,
  drawStrongBridge,
  isPurpleAt,
  press,
  showStress,
  startDrag,
} from './drawing';

const hint = (page: Page) => page.locator('.hint');
const type = (page: Page) => page.getByRole('combobox', { name: 'Joint type' });
const cost = (page: Page) => page.getByText(/^Cost /);

/** Picks the joint where the bridge rests on the left bank, with the joint tool. */
async function pickLeftJoint(page: Page, hasTouch: boolean): Promise<void> {
  const tool = page.getByRole('button', { name: 'Joint', exact: true });
  if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toBeVisible();
}

/** Presses the view there, clear of the end of the member. */
async function pressLeftJoint(page: Page, hasTouch: boolean): Promise<void> {
  const { x, y } = leftJoint(page);
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

function leftJoint(page: Page) {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return { x: 0.15 * width, y: 0.505 * height };
}

/** Whether the joint on the left bank is marked as failing. */
function isPurple(page: Page): Promise<boolean> {
  const { x, y } = leftJoint(page);
  // Beside the point that was pressed, which has a dot on it.
  return isPurpleAt(page, 0.8 * x, y);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Of steel on concrete ground, so that its joints start out bolted.
  await drawStrongBridge(page);
  await expect(cost(page)).not.toHaveText('Cost $0');
});

test('chooses no interaction, which changes the cost, and undoes it', async ({
  page,
  hasTouch,
}) => {
  await expect(type(page)).toBeHidden();
  const bolted = await cost(page).textContent();
  await pickLeftJoint(page, hasTouch);
  await expect(type(page)).toHaveValue('bolted');
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  await type(page).selectOption('separate');
  await expect(hint(page)).toHaveText(/passes the ground without touching/);
  await expect(cost(page)).not.toHaveText(bolted ?? '');
  await press(page, 'Undo');
  await expect(type(page)).toHaveValue('bolted');
  await expect(cost(page)).toHaveText(bolted ?? '');
});

test('with the joint tool, presses only pick joints', async ({ page, hasTouch }) => {
  await press(page, 'Joint');
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  await expect(hint(page)).toHaveText(/Press a joint/);
  for (let i = 0; i < 2; i++) {
    await pressLeftJoint(page, hasTouch);
    await expect(type(page)).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(type(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Joint' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  // Without the tool, only the member is there to pick.
  await pressLeftJoint(page, hasTouch);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expect(choices(page)).toBeHidden();
  await expect(type(page)).toBeHidden();
});

test('paints over joints to change them all at once', async ({ page, hasTouch }) => {
  const paint = page.getByRole('button', { name: 'Paint select' });
  const bolted = await cost(page).textContent();
  await expect(paint).toBeHidden();
  await press(page, 'Joint');
  await paint.click();
  await expect(paint).toHaveAttribute('aria-pressed', 'true');
  await expect(hint(page)).toHaveText(/^Drag over joints/);
  // From one bank to the other.
  const drag = await startDrag(page, hasTouch, 0.12, 0.505);
  await drag.to(0.88, 0.505);
  await drag.lift();
  await expect(hint(page)).toHaveText('2 joints selected: 2 bolted');
  await type(page).selectOption('separate');
  await expect(hint(page)).toHaveText('2 joints selected: 2 with no interaction');
  await expect(cost(page)).not.toHaveText(bolted ?? '');
  await press(page, 'Undo');
  await expect(hint(page)).toHaveText('2 joints selected: 2 bolted');
  await expect(cost(page)).toHaveText(bolted ?? '');
  // A press takes one out, and then only the other changes.
  await pressLeftJoint(page, hasTouch);
  await expect(hint(page)).toHaveText(/sits in the ground/);
  await type(page).selectOption('slide');
  await pressLeftJoint(page, hasTouch);
  await expect(hint(page)).toHaveText('2 joints selected: 1 bolted, 1 sliding');
  await expect(type(page).locator('option:checked')).toHaveText('Several types');
  await press(page, 'Select none');
  await expect(type(page)).toBeHidden();
  await expect(hint(page)).toHaveText(/^Drag over joints/);
});

test('similar materials start out merged, and others cannot be', async ({ page, hasTouch }) => {
  await pickLeftJoint(page, hasTouch);
  await expect(
    type(page).getByRole('option', { name: 'Merged', includeHidden: true }),
  ).toBeDisabled();
  await page.reload();
  // The design is still there. Take it away.
  await expect(cost(page)).not.toHaveText('Cost $0');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText('Cost $0');
  // Of concrete, as the ground is.
  await drawBridge(page);
  await pickLeftJoint(page, hasTouch);
  await expect(type(page)).toHaveValue('merged');
  await type(page).selectOption('separate');
  await expect(hint(page)).toHaveText(/passes the ground without touching/);
});

test('either part of a joint with an edge can keep the space', async ({ page, hasTouch }) => {
  await pickLeftJoint(page, hasTouch);
  const other = page.getByRole('button', { name: 'Keep the other' });
  await expect(other).toBeHidden();
  await type(page).selectOption('slide');
  await expect(hint(page)).toHaveText(/rests on the ground along the marked edge/);
  // The steel is kept, being stiffer, until the ground is.
  const whole = await cost(page).textContent();
  await press(page, 'Keep the other');
  await expect(cost(page)).not.toHaveText(whole ?? '');
  // Gluing them keeps that choice.
  const cut = await cost(page).textContent();
  await type(page).selectOption('glued');
  await expect(hint(page)).toHaveText(/glued to the ground along the marked edge/);
  await expect(cost(page)).toHaveText(cut ?? '');
  await press(page, 'Keep the other');
  await expect(cost(page)).toHaveText(whole ?? '');
});

test('says how near a joint is to giving way, and when it does', async ({ page, hasTouch }) => {
  const percent = async () => Number((await hint(page).innerText()).match(/(\d+)%/)?.[1]);
  await pickLeftJoint(page, hasTouch);
  await expect(hint(page)).toHaveText(/bolts keep it from lifting/);
  await showStress(page);
  await pickLeftJoint(page, hasTouch);
  await expect(hint(page)).toHaveText(/pulled hardest, \d+% of what this joint can take/);
  const alone = await percent();
  expect(alone).toBeGreaterThan(0);
  expect(alone).toBeLessThan(100);
  // Glue is far weaker than steel.
  await type(page).selectOption('glued');
  await expect(hint(page)).not.toHaveText(new RegExp(` ${alone}%`));
  await expect(hint(page)).toHaveText(/% of what this joint can take/);
  // What only slides has nothing to give way.
  await type(page).selectOption('slide');
  await expect(hint(page)).toHaveText(/rests on the ground along the marked edge/);
  await type(page).selectOption('bolted');
  await expect(hint(page)).toHaveText(new RegExp(` ${alone}%`));
});

test('a joint that is pulled too hard is marked while stress shows', async ({ page, hasTouch }) => {
  await pickLeftJoint(page, hasTouch);
  await type(page).selectOption('glued');
  await press(page, 'Loads');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const heavier = page.getByRole('button', { name: 'Heavier' });
  for (const x of [0.3, 0.4, 0.5, 0.6]) {
    await page.mouse.click(x * width, 0.4 * height);
    while (await heavier.isEnabled()) await heavier.click();
  }
  await press(page, 'Loads');
  await pickLeftJoint(page, hasTouch);
  await expect(hint(page)).toHaveText(/It gives way here: \d{3,}%/);
  await expect.poll(() => isPurple(page)).toBe(true);
  // Puts the tool down, and lets go of the joint.
  await press(page, 'Joint');
  await expect(hint(page)).toHaveText('A joint marked purple is pulled harder than it can take');
  expect(await isPurple(page)).toBe(true);
  // A member that is being drawn has joints too, and does not take the mark away.
  await press(page, 'Build');
  for (const y of [0.4, 0.6]) await page.mouse.click(0.45 * width, y * height);
  await expect(hint(page)).toHaveText(/draw the next one/);
  await expect.poll(() => isPurple(page)).toBe(true);
});
