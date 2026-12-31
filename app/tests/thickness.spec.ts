import { expect, type Page, test } from '@playwright/test';
import {
  coloursDown,
  dragMouse,
  drawThickBridge,
  press,
  settledCost,
  toggleTool,
  watchForProblems,
} from './drawing';

const thickness = (page: Page) => page.getByRole('combobox', { name: 'Thickness' });
const names = (page: Page) => thickness(page).locator('option').allTextContents();

/** Halfway down the middle of the beam in these tests, about 1.5 m up and down from there. */
async function column(page: Page): Promise<string[]> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const reach = (1.5 * width) / 33;
  const colours = await coloursDown(page, 0.4 * width, 0.5 * height - reach, 2 * reach);
  return colours.map(String);
}

/** The middle of the pixels that differ, as a share of the way down. */
function centre(before: string[], after: string[]): number {
  const changed = after.flatMap((colour, i) => (colour === before[i] ? [] : [i]));
  return changed.reduce((sum, i) => sum + i, 0) / changed.length / after.length;
}

test('the thickness of a member goes above or below its line, and it can still be bent', async ({
  page,
}) => {
  const problems = watchForProblems(page);
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  const empty = await column(page);
  await drawThickBridge(page);
  await expect(thickness(page)).toHaveValue('middle');
  const cost = await settledCost(page);
  const middle = centre(empty, await column(page));
  await thickness(page).selectOption('Above');
  await expect.poll(async () => centre(empty, await column(page))).toBeLessThan(middle - 0.05);
  await thickness(page).selectOption('Below');
  await expect.poll(async () => centre(empty, await column(page))).toBeGreaterThan(middle + 0.05);
  // It has as much material as before, only elsewhere. Its joints with the banks cover a little more.
  const dollars = (text: string) => Number(text.replace(/\D/g, ''));
  const moved = await settledCost(page);
  expect(Math.abs(dollars(moved) / dollars(cost) - 1)).toBeLessThan(0.03);

  await dragMouse(page, [0.3, 0.51], [0.3, 0.35]);
  await expect(page.getByRole('button', { name: 'Delete point' })).toBeEnabled();
  await expect(thickness(page)).toHaveValue('below');
  expect(await settledCost(page)).not.toBe(moved);
  await press(page, 'Undo');
  await press(page, 'Undo');
  await expect(thickness(page)).toHaveValue('above');
  expect(problems).toEqual([]);
});

test('the side is picked before drawing, and is left or right on a steep member', async ({
  page,
}) => {
  await page.goto('./');
  await toggleTool(page, 'Build');
  await thickness(page).selectOption('Above');
  // Drawn from right to left.
  await dragMouse(page, [0.7, 0.3], [0.3, 0.3]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expect(thickness(page)).toHaveValue('above');
  expect(await names(page)).toEqual(['Above', 'Middle', 'Below']);
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.8, 0.45], [0.86, 0.2]);
  await expect.poll(() => names(page)).toEqual(['Left', 'Middle', 'Right']);
  await expect(thickness(page)).toHaveValue('above');
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.17, 0.2], [0.23, 0.45]);
  await expect.poll(() => names(page)).toEqual(['Right', 'Middle', 'Left']);
  await expect(thickness(page)).toHaveValue('above');
  // A circle has no sides.
  await toggleTool(page, 'Shape');
  await expect(thickness(page)).toBeHidden();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.5 * width, 0.25 * height);
  await expect(page.locator('output', { hasText: /^(Size|Width) / })).toBeVisible();
  await expect(thickness(page)).toBeHidden();
});
