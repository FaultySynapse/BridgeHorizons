import { expect, type Page, test } from '@playwright/test';
import { drawBridge, drawStrongBridge, press } from './drawing';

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
async function isPurple(page: Page): Promise<boolean> {
  const { x, y } = leftJoint(page);
  // Beside the point that was pressed, which has a dot on it.
  const clip = { x: Math.round(0.8 * x), y: Math.round(y), width: 1, height: 1 };
  const png = (await page.screenshot({ clip })).toString('base64');
  const [red = 0, green = 0, blue = 0] = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, png);
  return red > green + 40 && blue > green + 40;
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
  await press(page, 'Draw');
  for (const y of [0.4, 0.6]) await page.mouse.click(0.45 * width, y * height);
  await expect(hint(page)).toHaveText(/Add more points/);
  await expect.poll(() => isPurple(page)).toBe(true);
});
