import { expect, type Page, test } from '@playwright/test';
import { activeTool, press, settledCost, startDrag, toggleTool } from './drawing';

const hint = (page: Page) => page.locator('.hint');

/** Where a place in metres is, as fractions of the view. About 35 m fit across it. */
function fromMetres(page: Page, x: number, y: number): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  return [0.5 + x / 35, 0.5 - (y * width) / 35 / height];
}

test('one drag removes a row of posts and leaves the deck, and one undo brings them back', async ({
  page,
  hasTouch,
}) => {
  const member = (...points: [number, number][]) => ({
    material: 'steel',
    curve: 'straight',
    stations: points.map(([x, y]) => ({ position: { x, y }, height: 1 })),
  });
  const posts = [-8, -4, 0, 4, 8].map((x) => member([x, 0], [x, 6]));
  const deck = member([-14, 0], [14, 0]);
  const save = (members: unknown[]) =>
    page.evaluate(
      (text) => window.localStorage.setItem('bridge-horizons.design.1.first-crossing', text),
      JSON.stringify({ members, joints: [] }),
    );
  await page.goto('./');
  await save([deck]);
  await page.reload();
  const bare = await settledCost(page);
  await save([...posts.slice(0, 2), deck, ...posts.slice(2)]);
  await page.reload();
  const whole = await settledCost(page);
  expect(whole).not.toBe(bare);

  await toggleTool(page, 'Remove');
  await expect(hint(page)).toHaveText(/^Drag across members/);
  const drag = await startDrag(page, hasTouch, ...fromMetres(page, -11, 4));
  await drag.to(...fromMetres(page, 11, 3));
  await expect(hint(page)).toHaveText('Let go to remove 5 members');
  await drag.lift();
  await expect(page.getByText(/^Cost /)).toHaveText(bare);
  await expect(hint(page)).toHaveText(/^Drag across members/);
  await press(page, 'Undo');
  await expect(page.getByText(/^Cost /)).toHaveText(whole);
  await expect(page.getByRole('button', { name: 'Tools', exact: true })).toBeVisible();

  // A press takes only one, and a reload keeps that.
  const at = fromMetres(page, 4, 4);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  if (hasTouch) await page.touchscreen.tap(at[0] * width, at[1] * height);
  else await page.mouse.click(at[0] * width, at[1] * height);
  await expect(page.getByText(/^Cost /)).not.toHaveText(whole);
  const four = await settledCost(page);
  expect(four).not.toBe(bare);
  await page.keyboard.press('Escape');
  await expect(activeTool(page)).toBeHidden();
  await page.reload();
  expect(await settledCost(page)).toBe(four);
});
