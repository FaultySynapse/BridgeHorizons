import { expect, type Page, test } from '@playwright/test';
import { activeTool, press, settledCost, startDrag, toggleTool } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const cost = (page: Page) => page.getByText(/^Cost /);

/** Where a place in metres is, as fractions of the view. About 35 m fit across it. */
function fromMetres(page: Page, x: number, y: number): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  return [0.5 + x / 35, 0.5 - (y * width) / 35 / height];
}

test('one drag selects a row of posts but not the deck, to change or delete them together', async ({
  page,
  hasTouch,
}) => {
  const pressAt = async (x: number, y: number) => {
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    if (hasTouch) await page.touchscreen.tap(x * width, y * height);
    else await page.mouse.click(x * width, y * height);
  };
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

  await toggleTool(page, 'Select');
  await expect(hint(page)).toHaveText(/^Drag across members/);
  const material = page.getByRole('combobox', { name: 'Material' });
  await expect(material).toBeHidden();
  const drag = await startDrag(page, hasTouch, ...fromMetres(page, -11, 4));
  await drag.to(...fromMetres(page, 11, 3));
  await expect(hint(page)).toHaveText('5 members selected');
  await drag.lift();
  await expect(material).toHaveValue('steel');

  // One change for all of them.
  await material.selectOption('timber');
  await expect(cost(page)).not.toHaveText(whole);
  await expect(hint(page)).toHaveText('5 members selected');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(whole);
  await expect(material).toHaveValue('steel');

  // A press takes one out, and that one stays.
  await pressAt(...fromMetres(page, 4, 4));
  await expect(hint(page)).toHaveText('4 members selected');
  await press(page, 'Delete selected');
  await expect(material).toBeHidden();
  await expect(cost(page)).not.toHaveText(whole);
  expect(await settledCost(page)).not.toBe(bare);
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(whole);
  await expect(hint(page)).toHaveText('4 members selected');

  await pressAt(...fromMetres(page, 4, 4));
  await expect(hint(page)).toHaveText('5 members selected');
  await page.keyboard.press('Delete');
  await expect(cost(page)).toHaveText(bare);
  await page.keyboard.press('Escape');
  await expect(activeTool(page)).toBeHidden();
  await page.reload();
  await expect(cost(page)).toHaveText(bare);
});
