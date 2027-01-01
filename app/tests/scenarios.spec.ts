import { expect, type Page, test } from '@playwright/test';
import {
  dragMouse,
  drawStrongBridge,
  openPassing,
  press,
  screenshot,
  settledCost,
  startAnew,
  startAt,
  startWith,
  toggleTool,
  wholeTest,
} from './drawing';

const map = (page: Page) => page.getByRole('dialog', { name: 'Scenarios' });
const timeline = (page: Page) => page.getByRole('slider', { name: 'Time' });

async function openMap(page: Page): Promise<void> {
  if (!(await page.locator('.goals').isVisible())) await press(page, 'Scenario');
  await press(page, 'All scenarios');
  await expect(map(page)).toBeVisible();
}

async function open(page: Page, scenario = ''): Promise<void> {
  await page.goto(`./${scenario && `?scenario=${scenario}`}`);
  await expect(page.getByText('Cost $0')).toBeVisible();
}

test('passing a level opens the next, and says what costs points', async ({ page }) => {
  await startAnew(page);
  await open(page, 'first-crossing');
  await openMap(page);
  await expect(map(page)).toContainText('0 achievement points to spend');
  const roads = map(page).locator('.to[data-built]');
  await expect(roads).toHaveCount(0);
  await expect(map(page)).toContainText('Locked. Pass Heavy load, then pay 2 achievement points');
  await page.keyboard.press('Escape');
  await expect(map(page)).toBeHidden();
  await press(page, 'Scenario');

  await openPassing(page);
  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  const end = await wholeTest(page);
  await timeline(page).fill(end);
  await expect(page.getByRole('link', { name: 'Next: Heavy load' })).toBeVisible();
  await expect(page.locator('.hint')).toBeHidden();

  await openMap(page);
  await expect(map(page)).toContainText('2 achievement points to spend');
  await expect(map(page)).toContainText('Passed, with 2 of 5 achievements');
  // Its tokens say what they are for, and which one the test earned.
  await expect(roads).toHaveCount(1);
  const tokens = map(page).getByRole('list', { name: 'Achievements' }).first();
  await expect(tokens.getByRole('listitem')).toHaveCount(5);
  await expect(tokens.getByText(/, earned$/)).toHaveCount(2);
  await map(page).getByRole('link', { name: 'Heavy load' }).click();
  await expect(page).toHaveURL(/scenario=heavy-load$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  await press(page, 'Scenario');
  await expect(page.getByRole('region', { name: 'Scenario', exact: true })).toContainText(
    'Heavy load',
  );
});

test('points pay for a branch, which has its own ground and materials', async ({ page }) => {
  await startAt(page, {
    'first-crossing': ['thrifty', 'timber'],
    'heavy-load': [],
  });
  await open(page);
  await openMap(page);
  await expect(map(page)).toContainText('2 achievement points to spend');
  await expect(map(page).getByRole('link', { name: 'Step up' })).toHaveCount(0);
  await press(page, 'Open for 2 achievement points');
  await expect(map(page)).toContainText('0 achievement points to spend');
  await expect(map(page).getByRole('link', { name: 'Step up' })).toBeFocused();
  await map(page).getByRole('link', { name: 'Step up' }).click();
  await expect(page).toHaveURL(/scenario=step-up$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  // There is only timber, so there is nothing to pick.
  await toggleTool(page, 'Build');
  await expect(page.getByRole('combobox', { name: 'Curve' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Material' })).toBeHidden();
});

test('each scenario keeps its design, and the game goes on where the player was', async ({
  page,
}) => {
  await startWith(page, { 'first-crossing': [] });
  await open(page);
  await drawStrongBridge(page);
  const cost = page.getByText(/^Cost \$[1-9]/);
  // It is saved as soon as the finished design is drawn, together with its cost.
  const saved = () =>
    page.evaluate(() => window.localStorage.getItem('bridge-horizons.design.1.first-crossing'));
  await expect.poll(saved).toContain('steel');
  const before = await cost.innerText();
  await open(page, 'heavy-load');
  // Without a scenario in the address.
  await open(page);
  await press(page, 'Scenario');
  await expect(page.getByRole('region', { name: 'Scenario', exact: true })).toContainText(
    'Heavy load',
  );
  await page.goto('./?scenario=first-crossing');
  await expect(cost).toHaveText(before);
  await press(page, 'Undo');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

for (const [what, material, says] of [
  ['possible', 'steel', /Not possible/],
  ['known', 'cheese', /^$/],
] as const) {
  test(`a saved design that is no longer ${what} stays stored until the player builds`, async ({
    page,
  }) => {
    const place = { position: { x: 0, y: 0 }, height: 1 };
    const member = { material, curve: 'straight', stations: [place, place] };
    const old = JSON.stringify({ members: [member], joints: [] });
    const key = 'bridge-horizons.design.1.first-crossing';
    const stored = () => page.evaluate((name) => window.localStorage.getItem(name), key);
    await page.addInitScript(([name, text]) => window.localStorage.setItem(name, text), [
      key,
      old,
    ] as const);
    await open(page);
    await expect(page.locator('.hint')).toHaveText(says);
    await press(page, 'Test');
    await press(page, 'Design');
    await expect(page.locator('.hint')).toHaveText('');
    expect(await stored()).toBe(old);
    await drawStrongBridge(page);
    await expect.poll(stored).not.toBe(old);
    await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  });
}

test('dev mode opens every scenario until it is left, and progress stays as it was', async ({
  page,
}) => {
  await startAt(page, { 'first-crossing': ['thrifty'] });
  const progress = () =>
    page.evaluate(() => window.localStorage.getItem('bridge-horizons.progress.1'));
  await open(page);
  const before = await progress();
  await openMap(page);
  // All ten lessons, Heavy load and the way past the tutorial.
  const links = map(page).getByRole('link');
  await expect(links).toHaveCount(12);
  await expect(map(page).getByRole('button', { name: 'Unlock all' })).toBeHidden();
  await press(page, 'Dev mode');
  await expect(links).toHaveCount(12);
  await press(page, 'Unlock all');
  await expect(links).toHaveCount(20);
  await expect(map(page)).toContainText('1 achievement point to spend');

  await map(page).getByRole('link', { name: 'Middle pier' }).click();
  await expect(page).toHaveURL(/scenario=middle-pier$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  await openMap(page);
  await expect(map(page).locator('[aria-current]')).toContainText('Middle pier');
  await expect(links).toHaveCount(20);
  await press(page, 'Lock again');
  await expect(links).toHaveCount(13);
  await expect(map(page).locator('[aria-current]')).toContainText('Locked');
  await press(page, 'Unlock all');
  await press(page, 'Leave dev mode');
  await expect(links).toHaveCount(13);
  expect(await progress()).toBe(before);
  // It was played last, but is locked again, so the first that is left to pass opens.
  await open(page);
  await press(page, 'Scenario');
  await expect(page.getByRole('region', { name: 'Scenario', exact: true })).toContainText(
    'Heavy load',
  );
});

test('dev mode builds example bridges that pass, and undo brings back what was there', async ({
  page,
}) => {
  await open(page);
  await drawStrongBridge(page);
  const own = await settledCost(page);
  const about = page.getByRole('region', { name: 'Scenario', exact: true });
  const example = about.getByRole('button', { name: 'Thin concrete arch' });
  await openMap(page);
  await press(page, 'Dev mode');
  await press(page, 'Close');
  await expect(example).toBeVisible();

  // From a test, which ends.
  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  await example.click();
  await expect(timeline(page)).toBeHidden();
  await expect(about).toBeHidden();
  await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeFocused();
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).not.toHaveText(own);
  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  await timeline(page).fill(await wholeTest(page));
  await expect(page.locator('.verdict')).toHaveText(/^Passed, with 4 of 5 achievements/);

  await press(page, 'Design');
  await press(page, 'Undo');
  await expect(cost).toHaveText(own);
  await openMap(page);
  await press(page, 'Leave dev mode');
  await press(page, 'Close');
  await expect(about).toBeVisible();
  await expect(example).toBeHidden();
});

test('clearing progress asks first, then starts again and keeps the bridges', async ({ page }) => {
  await startWith(page, { 'first-crossing': ['thrifty'], 'heavy-load': ['timber'] });
  await open(page);
  await openPassing(page);
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).toBeVisible();
  // A test that was passed is still on screen, and must not count again.
  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  await timeline(page).fill(await wholeTest(page));
  await openMap(page);
  const clear = map(page).getByRole('button', { name: 'Clear progress' });
  await expect(clear).toBeHidden();
  await press(page, 'Dev mode');
  await press(page, 'Unlock all');
  const passes = map(page).getByText(/^Passed, with/);
  await expect(passes).toHaveCount(7);
  const question = page.getByRole('dialog', { name: 'Clear all progress?' });

  await clear.click();
  await expect(question.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await clear.click();
  await question.getByRole('button', { name: 'Keep it' }).click();
  await expect(passes).toHaveCount(7);

  await clear.click();
  await question.getByRole('button', { name: 'Clear it all' }).click();
  await expect(passes).toHaveCount(0);
  await expect(map(page)).toContainText('0 achievement points to spend');
  // Only the lessons and the first level are open again, which the player is in.
  await expect(map(page).locator('.place').getByRole('link')).toHaveCount(0);
  await press(page, 'Close');
  await expect(timeline(page)).toBeHidden();
  await expect(
    page.getByRole('region', { name: 'Scenario', exact: true }).getByText('Earned'),
  ).toHaveCount(0);

  await page.goto('./');
  await expect(cost).toBeVisible();
  await openMap(page);
  await expect(map(page).getByText(/^Passed/)).toHaveCount(0);
});

test('the address of a locked scenario leads to the first', async ({ page }) => {
  await startAnew(page);
  await open(page, 'step-up');
  await press(page, 'Scenario');
  await expect(page.getByRole('region', { name: 'Scenario', exact: true })).toContainText('Plank');
});

test('a level says what is not as usual, and does not offer what it lacks', async ({ page }) => {
  await startWith(page, { 'first-crossing': [] });
  await open(page, 'rocky-gorge');
  await press(page, 'Scenario');
  const goals = page.getByRole('region', { name: 'Scenario', exact: true });
  await expect(goals).toContainText('Cable: 50% off');
  await expect(goals).toContainText('No glued joints');
  await press(page, 'Scenario');
  // The manual agrees.
  await press(page, 'Manual');
  const manual = page.getByRole('dialog', { name: 'Manual' });
  await manual.getByRole('tab', { name: 'Joints' }).click();
  await expect(manual.getByText('Not available here')).toHaveCount(1);
  await press(page, 'Close');
  await drawStrongBridge(page);
  await toggleTool(page, 'Joint');
  await press(page, 'Paint select');
  await dragMouse(page, [0.05, 0.5], [0.95, 0.5]);
  const type = page.getByRole('combobox', { name: 'Joint type' });
  await expect(type).toHaveValue('bolted');
  await expect(type.locator('option[value=glued]')).toBeDisabled();
  await expect(type.locator('option[value=slide]')).toBeEnabled();
});

test('all of the ground is in view before anything is built', async ({ page }) => {
  await startWith(page, { 'middle-pier': [] });
  await open(page, 'middle-pier');
  // Both banks and the pier, which reaches up to 3 m below the road.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const metre = (0.85 * width) / 58;
  const colourAt = async (x: number, y: number) => {
    const clip = { x: width / 2 + x * metre, y: height / 2 - y * metre, width: 4, height: 1 };
    return (await screenshot(page, { clip })).toString('base64');
  };
  const sky = await colourAt(12.5, -3.5);
  for (const x of [-26.5, -0.5, 26.5]) await expect.poll(() => colourAt(x, -3.5)).not.toBe(sky);
});

test('the map fits on a narrow phone, and keys do not reach the design behind it', async ({
  page,
}) => {
  await open(page);
  await drawStrongBridge(page);
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).toBeVisible();
  await page.setViewportSize({ width: 320, height: 460 });
  await openMap(page);
  const box = await map(page).boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
  const fits = (part: Element) => part.scrollWidth <= part.clientWidth;
  expect(await map(page).evaluate(fits)).toBe(true);
  expect(await map(page).locator('.tree').evaluate(fits)).toBe(true);
  // The drawn member is selected.
  await page.keyboard.press('Delete');
  await press(page, 'Close');
  await expect(map(page)).toBeHidden();
  await expect(cost).toBeVisible();
});

test('the map names each branch once, where nothing else is', async ({ page }) => {
  await startWith(page, {});
  await open(page, 'middle-pier');
  await openMap(page);
  const names = map(page).locator('.branch');
  await expect(names).toHaveText(['Town', 'Waterways', 'Highlands']);
  for (const width of [320, 640, 900, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    const name = await names.nth(1).boundingBox();
    const here = await map(page).getByText('You are here').boundingBox();
    if (!name || !here) throw new Error('Not shown');
    const isBeside = name.x + name.width <= here.x || name.y + name.height <= here.y;
    expect.soft(isBeside, `${width}`).toBe(true);
  }
});

test('the map opens where the player is, and scrolls with keys', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startWith(page, { 'middle-pier': [] });
  await open(page, 'middle-pier');
  await openMap(page);
  await expect(map(page).locator('[aria-current]')).toBeInViewport({ ratio: 0.9 });
  const tree = map(page).getByRole('region', { name: 'Map' });
  const scrolled = () => tree.evaluate((element) => element.scrollTop);
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press('PageUp');
  await expect.poll(scrolled).toBeLessThan(before);
});

test('the right mouse button drags the map, also from a scenario, and opens no menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 500 });
  await startWith(page, { 'first-crossing': [] });
  await open(page, 'heavy-load');
  await openMap(page);
  const tree = map(page).getByRole('region', { name: 'Map' });
  const link = map(page).getByRole('link', { name: 'First crossing' });
  await link.scrollIntoViewIfNeeded();
  const menus = await page.evaluateHandle(() => {
    const prevented: boolean[] = [];
    window.addEventListener('contextmenu', (event) => prevented.push(event.defaultPrevented));
    return prevented;
  });
  const scroll = () => tree.evaluate(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop]);
  const [left = 0, top = 0] = await scroll();
  const box = await link.boundingBox();
  if (!box) throw new Error('The link is not shown');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x - 60, y - 40, { steps: 3 });
  expect(await scroll()).toEqual([left + 60, top + 40]);
  await page.mouse.move(x - 20, y - 10);
  expect(await scroll()).toEqual([left + 20, top + 10]);
  await page.mouse.up({ button: 'right' });
  await page.mouse.move(x, y);
  expect(await scroll()).toEqual([left + 20, top + 10]);
  expect(await menus.jsonValue()).toEqual([true]);

  // Also while the left button is down, until the right one is released.
  await page.mouse.move(5, y);
  await page.mouse.down();
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(5, y - 30);
  expect(await scroll()).toEqual([left + 20, top + 40]);
  await page.mouse.up({ button: 'right' });
  await page.mouse.move(5, y - 60);
  expect(await scroll()).toEqual([left + 20, top + 40]);
  await page.mouse.up();
  await expect(map(page)).toBeVisible();
  await expect(page).toHaveURL(/scenario=heavy-load$/);
});

test('only the menu of a press on the map stays closed, wherever it comes', async ({ page }) => {
  await startWith(page, { 'first-crossing': [] });
  await open(page, 'heavy-load');
  await openMap(page);
  // Made up, because some systems send the menu only after the release.
  const closed = await map(page).evaluate((dialog) => {
    const tree = dialog.querySelector('.tree');
    const header = dialog.querySelector('header');
    if (!tree || !header) throw new Error('The map is not complete');
    // A made-up pointer cannot be captured.
    tree.setPointerCapture = () => {};
    const press = (at: Element) => {
      const how = { bubbles: true, pointerType: 'mouse', button: 2, buttons: 2 };
      at.dispatchEvent(new PointerEvent('pointerdown', how));
    };
    const menu = () =>
      !header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    press(tree);
    const released = [menu(), menu()];
    press(tree);
    press(header);
    const elsewhere = menu();
    press(tree);
    tree.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ContextMenu' }));
    return { released, elsewhere, key: menu() };
  });
  expect(closed).toEqual({ released: [true, false], elsewhere: false, key: false });
});

test('all of a scenario comes into view when keys reach it', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 420 });
  await startAt(page, { 'first-crossing': [], 'heavy-load': [], 'middle-pier': [] });
  await open(page);
  await openMap(page);
  // The way past the tutorial, its ten lessons and the two others that are open.
  for (let i = 0; i < 13; i++) await page.keyboard.press('Tab');
  const last = map(page).locator('.stage', { hasText: 'Middle pier' });
  await expect(last.getByRole('link')).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 0.99 });
});

test('says when the browser does not let it save', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('Blocked');
      },
    });
  });
  // The choice to leave the surroundings out cannot be read either, and they take seconds to draw.
  test.slow();
  const slowly = { timeout: 30_000 };
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible(slowly);
  await openMap(page);
  await expect(map(page)).toContainText('This browser does not let the game save them', slowly);
});
