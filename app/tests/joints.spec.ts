import { expect, type Page, test } from '@playwright/test';
import { drawBridge, drawStrongBridge, isPurpleAt, press, tallEnough } from './drawing';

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
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toHaveValue('bolted');
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeHidden();
  await type(page).selectOption('separate');
  await expect(hint(page)).toHaveText(/pass each other/);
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
  await pressLeftJoint(page, hasTouch);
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
  await pressLeftJoint(page, hasTouch);
  await expect(type(page)).toHaveValue('merged');
  await type(page).selectOption('separate');
  await expect(hint(page)).toHaveText(/pass each other/);
});

test('either part of a joint with an edge can keep the space', async ({ page, hasTouch }) => {
  await pressLeftJoint(page, hasTouch);
  const other = page.getByRole('button', { name: 'Keep the other' });
  await expect(other).toBeHidden();
  await type(page).selectOption('slide');
  await expect(hint(page)).toHaveText(/slide along the marked edge/);
  // The steel is kept, being stiffer, until the ground is.
  const whole = await cost(page).textContent();
  await press(page, 'Keep the other');
  await expect(cost(page)).not.toHaveText(whole ?? '');
  // Gluing them keeps that choice.
  const cut = await cost(page).textContent();
  await type(page).selectOption('glued');
  await expect(hint(page)).toHaveText(/glued along the marked edge/);
  await expect(cost(page)).toHaveText(cut ?? '');
  await press(page, 'Keep the other');
  await expect(cost(page)).toHaveText(whole ?? '');
});

test('Check says how near a joint is to giving way, and when it does', async ({
  page,
  hasTouch,
}) => {
  const percent = async () => Number((await hint(page).innerText()).match(/(\d+)%/)?.[1]);
  await pressLeftJoint(page, hasTouch);
  await expect(hint(page)).toHaveText(/bolted together/);
  await press(page, 'Check');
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
  await expect(hint(page)).toHaveText(/slide along the marked edge/);
  await type(page).selectOption('bolted');
  await expect(hint(page)).toHaveText(new RegExp(` ${alone}%`));
});

test.describe('with the whole bridge in view', () => {
  test.use(tallEnough);

  test('a joint that is pulled too hard is marked in Check', async ({ page, hasTouch }) => {
    await pressLeftJoint(page, hasTouch);
    await type(page).selectOption('glued');
    await press(page, 'Check');
    await expect(hint(page)).toHaveText(/pulled hardest/);
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    const heavier = page.getByRole('button', { name: 'Heavier' });
    for (const x of [0.3, 0.4, 0.5, 0.6]) {
      await press(page, 'Add load');
      await page.mouse.click(x * width, 0.4 * height);
      while (await heavier.isEnabled()) await heavier.click();
    }
    await pressLeftJoint(page, hasTouch);
    await expect(hint(page)).toHaveText(/It gives way here: \d{3,}%/);
    await expect.poll(() => isPurple(page)).toBe(true);
    await page.mouse.click(0.45 * width, 0.3 * height);
    await expect(hint(page)).toHaveText('A joint marked purple is pulled harder than it can take');
    expect(await isPurple(page)).toBe(true);
    // A member that is being drawn has joints too, and does not take the mark away.
    await press(page, 'Build');
    for (const y of [0.4, 0.6]) await page.mouse.click(0.45 * width, y * height);
    await expect(hint(page)).toHaveText(/draw the next one/);
    await expect.poll(() => isPurple(page)).toBe(true);
  });
});
