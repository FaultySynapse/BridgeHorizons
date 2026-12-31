import { expect, type Page, test } from '@playwright/test';
import {
  choices,
  choose,
  dragMouse,
  draw,
  press,
  settledCost,
  startDrag,
  watchForProblems,
} from './drawing';

const hint = (page: Page) => page.locator('.hint');
const kind = (page: Page) => page.getByRole('combobox', { name: 'Pattern type' });
const dollars = (cost: string) => Number(cost.replace(/\D/g, ''));

async function pressAt(page: Page, hasTouch: boolean, x: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  if (hasTouch) await page.touchscreen.tap(x * width, y * height);
  else await page.mouse.click(x * width, y * height);
}

test('draws a truss with one drag, changes it as a whole, and undoes it', async ({
  page,
  hasTouch,
}) => {
  const problems = watchForProblems(page);
  await page.goto('./');
  await press(page, 'Pattern');
  await expect(hint(page)).toHaveText(/^Drag from corner to corner/);
  const drag = await startDrag(page, hasTouch, 0.1, 0.4);
  await drag.to(0.9, 0.5);
  await drag.lift();
  const steps = page.getByText(/^\d+ steps$/);
  await expect(steps).toBeVisible();
  const first = dollars(await settledCost(page));
  const before = Number.parseInt((await steps.textContent()) ?? '', 10);

  await press(page, 'Fewer');
  await expect(steps).toHaveText(`${before - 2} steps`);
  await expect.poll(async () => dollars(await settledCost(page))).toBeLessThan(first);
  await press(page, 'Undo');
  await press(page, 'Thinner');
  await expect.poll(async () => dollars(await settledCost(page))).toBeLessThan(first);

  await press(page, 'Done');
  await expect(steps).toBeHidden();
  await press(page, 'Undo');
  await press(page, 'Undo');
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(problems).toEqual([]);
});

test('fills the space between two members, and keeps that', async ({ page, hasTouch }) => {
  await page.goto('./');
  await draw(page, 0.1, 0.9, 0.5);
  await draw(page, 0.1, 0.9, 0.35);
  const before = dollars(await settledCost(page));
  await press(page, 'Pattern');
  await kind(page).selectOption('posts');
  await pressAt(page, hasTouch, 0.4, 0.5);
  await expect(hint(page)).toHaveText(/on the other side/);
  await pressAt(page, hasTouch, 0.6, 0.35);
  await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
  await expect.poll(async () => dollars(await settledCost(page))).toBeGreaterThan(before);
  const filled = await settledCost(page);
  await page.reload();
  await expect(page.getByText(/^Cost /)).toHaveText(filled);
});

test('where members cross, a list tells which one to fill from', async ({ page, hasTouch }) => {
  await page.goto('./');
  await draw(page, 0.1, 0.9, 0.5);
  await draw(page, 0.1, 0.9, 0.35);
  await press(page, 'Build');
  await dragMouse(page, [0.5, 0.42], [0.5, 0.6]);
  await press(page, 'Pattern');
  await kind(page).selectOption('posts');
  await pressAt(page, hasTouch, 0.5, 0.5);
  await expect(hint(page)).toHaveText(/Pick one$/);
  await expect(choices(page).getByRole('button')).toHaveCount(2);
  await choose(page, /member 1/);
  await expect(choices(page)).toBeHidden();
  await pressAt(page, hasTouch, 0.6, 0.35);
  await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
});
