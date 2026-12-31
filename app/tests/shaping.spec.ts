import { expect, type Page, test } from '@playwright/test';
import {
  dragMouse,
  drawn,
  drawStrongBridge,
  press,
  settledCost,
  showStress,
  startDrag,
  toggleTool,
} from './drawing';

const heights = (page: Page) => page.locator('.member output.heights');
const hint = (page: Page) => page.locator('.hint');

/** Drags from a button, this many pixels to the right and up. */
async function pull(page: Page, hasTouch: boolean, name: RegExp, across: number, up: number) {
  const button = page.getByRole('button', { name });
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  if (!box) throw new Error('Not on screen');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const drag = await startDrag(page, hasTouch, x / width, y / height);
  await drag.to((x + across) / width, (y - up) / height);
  return drag;
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  await expect(heights(page)).toHaveText('Height 0.3 m');
});

test('dragging up from the height makes a member thicker, in one step to undo', async ({
  page,
  hasTouch,
}) => {
  const before = await settledCost(page);
  const button = page.locator('.member').getByRole('button', { name: /^Height/ });
  const box = await button.boundingBox();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  if (!box) throw new Error('Not on screen');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const drag = await startDrag(page, hasTouch, x / width, y / height);
  await expect(hint(page)).toHaveText('Drag up for thicker, down for thinner');
  await drag.to(x / width, (y - 50) / height);
  await expect(hint(page)).toBeHidden();
  await expect(heights(page)).toHaveText('Height 0.5 m');
  await drag.lift();
  await expect(heights(page)).toHaveText('Height 0.5 m');
  await expect(page.getByText(/^Cost /)).not.toHaveText(before);
  await press(page, 'Undo');
  await expect(heights(page)).toHaveText('Height 0.3 m');
  await expect(page.getByText(/^Cost /)).toHaveText(before);
});

test('an arch thickens the ends, and a move leaves them', async ({ page, hasTouch }) => {
  await (await pull(page, hasTouch, /^Arch$/, 0, 50)).lift();
  await expect(heights(page)).toHaveText('Height 0.3 to 0.5 m');
  const { width } = page.viewportSize() ?? { width: 0 };
  // Four times as slow as the drag: this is 12 m of the 33 m across the view, or slightly more near
  // the bottom, which is closer.
  const drag = await pull(page, hasTouch, /^Move$/, 0, (12 * width) / 33);
  await expect(page.locator('.reading.held')).toHaveText(/^3(\.\d+)? m up$/);
  await drag.lift();
  await expect(page.locator('.reading.held')).toBeHidden();
  await expect(heights(page)).toHaveText('Height 0.3 to 0.5 m');
  await press(page, 'Undo');
  await press(page, 'Undo');
  await expect(heights(page)).toHaveText('Height 0.3 m');
});

test('the arrow keys do the same, and Escape drops a drag', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Needs a keyboard.');
  const height = page.locator('.member').getByRole('button', { name: /^Height/ });
  await height.focus();
  await page.keyboard.press('ArrowUp');
  await expect(heights(page)).toHaveText('Height 0.4 m');
  await page.keyboard.press('ArrowDown');
  await expect(heights(page)).toHaveText('Height 0.3 m');
  const drag = await pull(page, hasTouch, /^Height/, 0, 50);
  await expect(heights(page)).toHaveText('Height 0.5 m');
  await page.keyboard.press('Escape');
  await expect(heights(page)).toHaveText('Height 0.3 m');
  await drag.lift();
  await expect(heights(page)).toHaveText('Height 0.3 m');
});

test('a drag that is interrupted changes nothing', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'A mouse is enough to try this.');
  const button = page.locator('.member').getByRole('button', { name: /^Height/ });
  await button.evaluate((element: HTMLElement) => {
    element.addEventListener('pointerdown', ({ pointerId }) => {
      element.dataset.pointer = String(pointerId);
    });
  });
  const drag = await pull(page, hasTouch, /^Height/, 0, 50);
  await expect(heights(page)).toHaveText('Height 0.5 m');
  await button.evaluate((element: HTMLElement) => {
    const pointerId = Number(element.dataset.pointer);
    element.dispatchEvent(new PointerEvent('pointercancel', { pointerId }));
  });
  await expect(heights(page)).toHaveText('Height 0.3 m');
  await drag.to(0.5, 0.2);
  await drag.lift();
  await expect(heights(page)).toHaveText('Height 0.3 m');
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
});

test('the menu at a point changes only that one', async ({ page, hasTouch }) => {
  const menu = page.getByRole('group', { name: 'Point' });
  await expect(menu).toBeHidden();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const bend = await startDrag(page, hasTouch, 0.5, 0.5);
  await bend.to(0.5, 0.35);
  await expect(menu).toBeHidden();
  await bend.lift();
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();

  await (await pull(page, hasTouch, /^Point height/, 0, 50)).lift();
  await expect(page.getByText('Point height 0.5 m')).toBeVisible();
  await expect(heights(page)).toHaveText('Height 0.3 to 0.5 m');

  // Four times as slow as the drag: this is 8 m of the 33 m across the view.
  const move = await pull(page, hasTouch, /^Move point$/, (-8.2 * width) / 33, 0);
  await expect(hint(page)).toHaveText('2 m across');
  expect(await menu.boundingBox()).toEqual(box);
  await move.lift();
  await expect.poll(async () => (await menu.boundingBox())?.x).toBeLessThan((box?.x ?? 0) - 10);

  await press(page, 'Delete point');
  await expect(menu).toBeHidden();
  await expect(heights(page)).toHaveText('Height 0.3 m');
  // Pressing it again brings the menu back, and pressing elsewhere closes it.
  await press(page, 'Undo');
  await expect(menu).toBeVisible();
  const elsewhere = { x: 0.9 * width, y: 0.2 * height };
  await (hasTouch
    ? page.touchscreen.tap(elsewhere.x, elsewhere.y)
    : page.mouse.click(elsewhere.x, elsewhere.y));
  await expect(menu).toBeHidden();
});

test('a second press on Delete point does not reach the view', async ({ page, hasTouch }) => {
  await toggleTool(page, 'Build');
  const draw = await startDrag(page, hasTouch, 0.3, 0.3);
  await draw.to(0.7, 0.3);
  await draw.lift();
  const bend = await startDrag(page, hasTouch, 0.5, 0.3);
  await bend.to(0.5, 0.4);
  await bend.lift();
  const box = await page.getByRole('button', { name: 'Delete point' }).boundingBox();
  if (!box) throw new Error('Not on screen');
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('group', { name: 'Point' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
});

test('a low screen still tells how far a point is moved', async ({ page, hasTouch }) => {
  const bend = await startDrag(page, hasTouch, 0.5, 0.5);
  await bend.to(0.5, 0.45);
  await bend.lift();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByRole('group', { name: 'Point' })).toBeVisible();
  await expect(hint(page)).toBeHidden();
  const move = await pull(page, hasTouch, /^Move point$/, 0, 60);
  await expect(hint(page)).toHaveText(/ up$/);
  await expect(hint(page)).toBeVisible();
  await move.lift();
});

test('the keys keep their place when the menu at a point goes', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Needs a keyboard.');
  const bend = await startDrag(page, hasTouch, 0.5, 0.5);
  await bend.to(0.5, 0.35);
  await bend.lift();
  const menu = page.getByRole('group', { name: 'Point' });
  await menu.getByRole('button', { name: 'Move point' }).focus();
  // Out of view, where it would otherwise close.
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp');
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: 'Delete point' }).press('Enter');
  await expect(menu).toBeHidden();
  await expect(page.locator('.member').getByRole('button', { name: /^Height/ })).toBeFocused();
});

test('the menu at a point makes way for panels that open or grow', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'A phone has no room for both.');
  const menu = page.getByRole('group', { name: 'Point' });
  const boxOf = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not on screen`);
    return box;
  };
  const keepsClearOf = (selector: string) =>
    expect
      .poll(async () => {
        const [a, b] = [await boxOf('.point-menu'), await boxOf(selector)];
        return (
          a.x >= b.x + b.width ||
          b.x >= a.x + a.width ||
          a.y >= b.y + b.height ||
          b.y >= a.y + a.height
        );
      })
      .toBe(true);
  // An end goes up to where the list of goals opens.
  const left = await startDrag(page, hasTouch, 0.07, 0.5);
  await left.to(0.1, 0.33);
  await left.lift();
  await expect(menu).toBeVisible();
  await press(page, 'Scenario');
  await expect(page.locator('.goals')).toBeVisible();
  await keepsClearOf('.goals');
  await expect(menu).toBeVisible();
  await press(page, 'Scenario');
  await press(page, 'Undo');

  // The other goes up to the layers, which grow once there are results.
  await showStress(page);
  await page.mouse.click(640, 360);
  const right = await startDrag(page, hasTouch, 0.93, 0.5);
  await right.to(0.9, 0.28);
  await right.lift();
  await expect(menu).toBeVisible();
  for (const layer of ['Stress', 'Forces', 'Stress', 'Forces']) {
    await press(page, layer);
    await keepsClearOf('.layers');
  }
});

test('the menu at a point stays under the finger while it is pressed', async ({ page }) => {
  await press(page, 'Undo');
  await toggleTool(page, 'Build');
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  await dragMouse(page, [0.2, 0.35], [0.8, 0.35]);
  await drawn(page);
  await dragMouse(page, [0.5, 0.35], [0.5, 0.55]);
  await drawn(page);
  const menu = page.getByRole('group', { name: 'Point' });
  await expect(menu).toBeVisible();
  // Every place that it goes to, also the ones that it leaves at once.
  const places = await menu.evaluate(async (element) => {
    const seen = new Set<string>();
    const look = () => seen.add((element as HTMLElement).style.getPropertyValue('--y'));
    look();
    const observer = new MutationObserver(look);
    observer.observe(element, { attributes: true });
    const thicker = element.querySelector<HTMLElement>('[aria-label="Thicker here"]');
    for (let i = 0; i < 3; i++) {
      thicker?.click();
      await new Promise((done) => setTimeout(done, 300));
    }
    observer.disconnect();
    return [...seen];
  });
  expect(places).toHaveLength(1);
});
