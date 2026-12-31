import { expect, type Page, test } from '@playwright/test';
import {
  choices,
  choose,
  draw,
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

/** Picks the joint where the bridge rests on the left bank. */
async function pickLeftJoint(page: Page, hasTouch: boolean): Promise<void> {
  await pressLeftJoint(page, hasTouch);
  await choose(page, /joint/);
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

test('a press on a joint offers it and the member, and lights up what is pointed at', async ({
  page,
  hasTouch,
}) => {
  await pressLeftJoint(page, hasTouch);
  await expect(choices(page).getByRole('button')).toHaveText([
    /^Bolted joint.*steel member/,
    /^Steel member/,
  ]);
  await expect(hint(page)).toHaveText(/Pick one$/);
  await expect(type(page)).toBeHidden();
  await choose(page, /^Steel member/);
  await expect(choices(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  // The place that was pressed is on the path of what is selected now, and still means both.
  await pressLeftJoint(page, hasTouch);
  await choose(page, /joint/);
  await expect(type(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  await pressLeftJoint(page, hasTouch);
  await page.keyboard.press('Escape');
  await expect(choices(page)).toBeHidden();
  await expect(type(page)).toBeVisible();
});

test('a finger slides over the list and picks where it lifts', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  const rows = choices(page).getByRole('button');
  const middle = async (index: number): Promise<[number, number]> => {
    const box = await rows.nth(index).boundingBox();
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    if (!box) throw new Error('No such row');
    return [(box.x + box.width / 2) / width, (box.y + box.height / 2) / height];
  };
  const finger = await startDrag(page, hasTouch, ...(await middle(0)));
  await expect(rows.nth(0)).toHaveClass('lit');
  await finger.to(...(await middle(1)));
  await expect(rows.nth(1)).toHaveClass('lit');
  await expect(rows.nth(0)).not.toHaveClass('lit');
  // Also when it comes back to where it began.
  await finger.to(...(await middle(0)));
  await finger.lift();
  await expect(type(page)).toBeVisible();
  await expect(choices(page)).toBeHidden();
  await page.waitForTimeout(500);
  await pressLeftJoint(page, hasTouch);
  const other = await startDrag(page, hasTouch, ...(await middle(0)));
  await other.to(...(await middle(1)));
  await other.lift();
  await expect(choices(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  // The keys still work after that.
  await page.waitForTimeout(500);
  await pressLeftJoint(page, hasTouch);
  await rows.nth(0).press('Enter');
  await expect(type(page)).toBeVisible();
});

test('the keys can pick from the list', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  const row = choices(page).getByRole('button', { name: /joint/ });
  await row.focus();
  await expect(row).toHaveClass('lit');
  await page.keyboard.press('Enter');
  await expect(type(page)).toBeFocused();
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
  await page.mouse.click(0.45 * width, 0.38 * height);
  await expect(hint(page)).toHaveText('A joint marked purple is pulled harder than it can take');
  expect(await isPurple(page)).toBe(true);
  // A member that is being drawn has joints too, and does not take the mark away.
  await press(page, 'Build');
  for (const y of [0.4, 0.6]) await page.mouse.click(0.45 * width, y * height);
  await expect(hint(page)).toHaveText(/draw the next one/);
  await expect.poll(() => isPurple(page)).toBe(true);
});

test('pressing a point again swaps its menu for the list, and picking the point brings it back', async ({
  page,
  hasTouch,
}) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // One that begins inside the bank.
  await press(page, 'Undo');
  await draw(page, 0.13, 0.93, 0.5, 'steel');
  const pressEnd = async () => {
    if (hasTouch) await page.touchscreen.tap(0.13 * width, 0.5 * height);
    else await page.mouse.click(0.13 * width, 0.5 * height);
  };
  const menu = page.getByRole('group', { name: 'Point' });
  await pressEnd();
  await expect(menu).toBeVisible();
  await expect(choices(page)).toBeHidden();
  await pressEnd();
  await expect(menu).toBeHidden();
  await expect(choices(page).getByRole('button')).toHaveText([
    /^Point 1 of 2/,
    /^Bolted joint/,
    /^Steel member/,
  ]);
  // Where the menu then puts a button. The press must not reach that.
  const before = await page.locator('.member output.heights').textContent();
  const row = choices(page).getByRole('button', { name: /^Point 1/ });
  const box = await row.boundingBox();
  if (!box) throw new Error('No row');
  const place = { x: 0.6 * box.width, y: 12 };
  if (hasTouch) await row.tap({ position: place });
  else await row.dblclick({ position: place });
  await expect(menu).toBeVisible();
  await expect(choices(page)).toBeHidden();
  await expect(page.locator('.member output.heights')).toHaveText(before ?? '');
});

test('the list goes when the screen turns, and leaves the controls free on a small one', async ({
  page,
  hasTouch,
}) => {
  await pressLeftJoint(page, hasTouch);
  await expect(choices(page)).toBeVisible();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(choices(page)).toBeHidden();
  // The view starts out with the whole bridge in it.
  await page.reload();
  await expect(cost(page)).not.toHaveText('Cost $0');
  await pressLeftJoint(page, hasTouch);
  await expect(choices(page)).toBeVisible();
  const list = await choices(page).boundingBox();
  const tools = await page.locator('.toolbar.tools').boundingBox();
  expect((list?.y ?? 0) + (list?.height ?? 0)).toBeLessThanOrEqual(tools?.y ?? 0);
});
