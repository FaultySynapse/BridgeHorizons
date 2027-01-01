import { expect, type Page, test } from '@playwright/test';
import {
  activeTool,
  dragMouse,
  screenshot,
  settledCost,
  startDrag,
  toggleTool,
  wayBack,
} from './drawing';

const cost = (page: Page) => page.getByText(/^Cost /);
const hint = (page: Page) => page.locator('.hint');
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** Presses the view at a fraction of its width and height, by touch where the device has it. */
async function tap(page: Page, hasTouch: boolean, x: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  if (hasTouch) await page.touchscreen.tap(x * width, y * height);
  else await page.mouse.click(x * width, y * height);
}

async function zoomOut(page: Page, times: number): Promise<void> {
  const wheel = { deltaY: 1000, clientX: 200, clientY: 300 };
  for (let i = 0; i < times; i++) await page.locator('#viewport').dispatchEvent('wheel', wheel);
}

const centreColour = (page: Page) => colourAt(page, 0.5, 0.5);

/** Waits for a blue dot, which shows once the member is drawn. */
async function seeDot(page: Page, x: number, y: number): Promise<void> {
  const blueness = async () => {
    const [red = 0, , blue = 0] = (await colourAt(page, x, y)).split(',').map(Number);
    return blue - red;
  };
  await expect.poll(blueness).toBeGreaterThan(80);
}

/** Average colour of a small patch of the view, around a fraction of its width and height. */
async function colourAt(page: Page, x: number, y: number): Promise<string> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: x * width - 2, y: y * height - 2, width: 4, height: 4 };
  const png = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data.join();
  }, png);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
});

const done = (page: Page) => page.getByRole('button', { name: 'Done', exact: true });

test('a cable is offered, and is thinner and cheaper than steel', async ({ page }) => {
  const material = page.getByRole('combobox', { name: 'Material' });
  await toggleTool(page, 'Build');
  await expect(material.getByRole('option')).toHaveText(['Steel', 'Concrete', 'Timber', 'Cable']);
  await material.selectOption('steel');
  await dragMouse(page, [0.1, 0.5], [0.9, 0.5]);
  const height = page.locator('output.heights:visible');
  await expect(height).toHaveText('Height 0.3 m');
  const paid = async () => Number((await settledCost(page)).replace(/\D/g, ''));
  await expect.poll(paid).toBeGreaterThan(0);
  const steel = await paid();
  await material.selectOption('cable');
  await expect(height).toHaveText('Height 0.2 m');
  // Two thirds as thick, at 60% of the price. Its joints cost a little too.
  await expect.poll(async () => (await paid()) / steel).toBeLessThan(0.55);
  await press(page, 'Lower');
  await expect(height).toHaveText('Height 0.15 m');
});

test('draws a member by its two ends, then undoes and redoes it', async ({ page, hasTouch }) => {
  const empty = await centreColour(page);
  await toggleTool(page, 'Build');
  await expect(done(page)).toBeHidden();
  await tap(page, hasTouch, 0.2, 0.5);
  await expect(hint(page)).toBeHidden();
  await tap(page, hasTouch, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await done(page).click();
  await expect(done(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Build' })).toBeVisible();
  await expect.poll(() => centreColour(page)).not.toBe(empty);
  const finished = await settledCost(page);

  for (let i = 0; i < 2; i++) await press(page, 'Undo');
  await expect(cost(page)).toHaveText('Cost $0');
  for (let i = 0; i < 2; i++) await press(page, 'Redo');
  await expect(cost(page)).toHaveText(finished);
});

test('one drag draws a member, which is then changed like any other', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  const label = page.locator('.reading.held');
  await toggleTool(page, 'Build');
  const drag = await startDrag(page, hasTouch, 0.2, 0.5);
  await drag.to(0.8, 0.5);
  await expect(label).toHaveText(/^\d+ m across$/);
  await drag.lift();
  await expect(label).toBeHidden();
  await expect(done(page)).toBeVisible();
  const straight = await settledCost(page);

  // Away from the middle, which has a dot.
  const bend = await startDrag(page, hasTouch, 0.36, 0.5);
  await bend.to(0.36, 0.4);
  await expect(label).toHaveText(/ across, \d+ m up$/);
  // The menu would be in the way of the drag.
  await expect(page.getByRole('group', { name: 'Point' })).toBeHidden();
  await bend.lift();
  await expect(cost(page)).not.toHaveText(straight);
  await expect(page.getByRole('button', { name: 'Delete point' })).toBeEnabled();
  const bent = await settledCost(page);

  const next = await startDrag(page, hasTouch, 0.2, 0.25);
  await next.to(0.8, 0.25);
  await next.lift();
  // That moved the view. The next one takes the tool again.
  await expect(cost(page)).toHaveText(bent);
  await done(page).click();
  await expect(done(page)).toBeHidden();
  await expect(cost(page)).toHaveText(bent);
});

test('material and curve stay in view, and can change before, during and after drawing', async ({
  page,
  hasTouch,
}) => {
  const material = page.getByRole('combobox', { name: 'Material' });
  const curve = page.getByRole('combobox', { name: 'Curve' });
  await toggleTool(page, 'Build');
  await curve.selectOption('smooth');
  await tap(page, hasTouch, 0.2, 0.5);
  await material.selectOption('timber');
  await tap(page, hasTouch, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const timber = await settledCost(page);
  await material.selectOption('steel');
  await expect(cost(page)).not.toHaveText(timber);
  await done(page).click();
  await expect(material).toBeHidden();
  await toggleTool(page, 'Build');
  // The next one starts out the same.
  await expect(material).toHaveValue('steel');
  await expect(curve).toHaveValue('smooth');
  await press(page, 'Back');
  await expect(material).toBeHidden();
  // Selecting it brings them back, and Done lets go of it.
  await tap(page, hasTouch, 0.5, 0.5);
  await expect(material).toHaveValue('steel');
  await expect(curve).toHaveValue('smooth');
  await done(page).click();
  await expect(material).toBeHidden();
});

test('dragging moves the view when not drawing', async ({ page, browserName, hasTouch }) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await toggleTool(page, 'Build');
  await tap(page, hasTouch, 0.4, 0.5);
  await tap(page, hasTouch, 0.6, 0.5);
  const drawn = await centreColour(page);
  const finished = await settledCost(page);
  // Away from the member, which would bend.
  const drag = await startDrag(page, hasTouch, 0.5, 0.3);
  await drag.to(0.5, 0.55);
  await drag.lift();
  await expect.poll(() => centreColour(page)).not.toBe(drawn);
  await expect(cost(page)).toHaveText(finished);
});

/** Draws a level member across the middle of the view, which leaves it selected. */
async function drawAcross(page: Page, hasTouch: boolean): Promise<void> {
  // Makes the grid fine enough that a point is always within reach of where it was placed.
  await zoomOut(page, 2);
  await toggleTool(page, 'Build');
  await tap(page, hasTouch, 0.2, 0.4);
  await tap(page, hasTouch, 0.8, 0.4);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeVisible();
}

test('adjusts the heights of a member and of one point', async ({ page, hasTouch }) => {
  await drawAcross(page, hasTouch);
  await expect(page.getByText('Height 0.8 m', { exact: true })).toBeVisible();
  const before = await settledCost(page);
  await press(page, 'Higher');
  await press(page, 'Higher');
  await expect(page.getByText('Height 1 m', { exact: true })).toBeVisible();
  await expect(cost(page)).not.toHaveText(before);

  await tap(page, hasTouch, 0.8, 0.4);
  await press(page, 'Thinner here');
  await expect(page.getByText('Point height 0.9 m')).toBeVisible();
  await expect(page.getByText('Height 0.9 to 1 m', { exact: true })).toBeVisible();
  for (let i = 0; i < 3; i++) await press(page, 'Undo');
  await expect(cost(page)).toHaveText(before);
});

test('fills in the heights from a profile', async ({ page, hasTouch }) => {
  await drawAcross(page, hasTouch);
  const constant = await settledCost(page);
  const profile = page.getByRole('combobox', { name: 'Height profile' });
  await profile.selectOption('Arched');
  await expect(page.getByText('Height 0.4 to 0.8 m', { exact: true })).toBeVisible();
  await expect(cost(page)).not.toHaveText(constant);
  await expect(profile).toHaveValue('arched');
  // An arch gave the member a point in the middle, where it is slender.
  await tap(page, hasTouch, 0.5, 0.4);
  await expect(page.getByText('Point height 0.4 m')).toBeVisible();

  await profile.selectOption('Constant');
  await expect(cost(page)).toHaveText(constant);
  await press(page, 'Undo');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(constant);
  await expect(page.getByText('Height 0.8 m', { exact: true })).toBeVisible();
});

test('the keyboard reaches every height profile', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Needs a keyboard.');
  await drawAcross(page, hasTouch);
  const profile = page.getByRole('combobox', { name: 'Height profile' });
  await profile.focus();
  for (const name of ['constant', 'tapered', 'arched']) {
    await page.keyboard.press('ArrowDown');
    await expect(profile).toHaveValue(name);
  }
});

test('selects a member again to restyle or delete it', async ({ page, hasTouch }) => {
  await drawAcross(page, hasTouch);
  await tap(page, hasTouch, 0.5, 0.25);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeHidden();
  await tap(page, hasTouch, 0.5, 0.4);
  const concrete = await settledCost(page);
  await page.getByRole('combobox', { name: 'Material' }).selectOption('steel');
  await expect(cost(page)).not.toHaveText(concrete);
  await press(page, 'Delete member');
  await expect(cost(page)).toHaveText('Cost $0');
});

test('drags a point of the selected member', async ({ page, browserName, hasTouch }) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await drawAcross(page, hasTouch);
  const before = await settledCost(page);
  const drag = await startDrag(page, hasTouch, 0.8, 0.4);
  await drag.to(0.6, 0.4);
  await drag.lift();
  await expect(cost(page)).not.toHaveText(before);
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(before);
});

test('bends a selected member by the dot in its middle, and drags its end to make it longer', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await toggleTool(page, 'Build');
  // At first, 33.6 m fit across the middle of the view, and the ground is level with it.
  const across = (x: number) => 0.5 + x / 33.6;
  for (const x of [-8, 8]) await tap(page, hasTouch, across(x), 0.5);
  await seeDot(page, across(0), 0.5);
  const remove = page.getByRole('button', { name: 'Delete point' });
  await expect(remove).toBeHidden();
  const straight = await settledCost(page);
  const drag = await startDrag(page, hasTouch, across(0), 0.5);
  await drag.to(across(0), 0.35);
  await drag.lift();
  await expect(cost(page)).not.toHaveText(straight);
  await expect(hint(page)).toBeHidden();
  await expect(page.getByText(/^Point height/)).toBeVisible();
  // The new point is selected, so one press takes it away again.
  await remove.click();
  await expect(cost(page)).toHaveText(straight);

  const longer = await startDrag(page, hasTouch, across(8), 0.5);
  await longer.to(across(13), 0.5);
  await longer.lift();
  await expect(cost(page)).not.toHaveText(straight);
  await expect(remove).toBeDisabled();
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(straight);
});

test('pinching while drawing zooms without placing a point', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(!hasTouch || browserName !== 'chromium', 'Multi-touch needs the Chromium protocol.');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', gaps: number[]) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: gaps.map((gap, id) => ({ x: width / 2 + gap, y: height / 2, id })),
    });
  await toggleTool(page, 'Build');
  const before = await screenshot(page);
  await send('touchStart', [-30]);
  await send('touchStart', [-30, 30]);
  await send('touchMove', [-90, 90]);
  await send('touchEnd', []);
  await expect(hint(page)).toHaveText('Drag from where the member starts to its end');
  await expect.poll(async () => before.equals(await screenshot(page))).toBe(false);
});

test('fit keeps the member being drawn in view', async ({ page, hasTouch }) => {
  await toggleTool(page, 'Build');
  // Zoom out, so that the points land outside the area shown when there is nothing to fit.
  await zoomOut(page, 4);
  await tap(page, hasTouch, 0.75, 0.4);
  await tap(page, hasTouch, 0.95, 0.4);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await press(page, 'Fit');
  // Let the fitted view reach the screen, so that the old view cannot pass the check.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
  // Without the member there is less to see, and the view stays where it is.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: 0, y: 0.25 * height, width, height: 0.4 * height };
  const fitted = await screenshot(page, { clip });
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText('Cost $0');
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
  expect((await screenshot(page, { clip })).equals(fitted)).toBe(false);
});

test('fit shows the banks beside a short member', async ({ page, hasTouch }) => {
  const bank = () => colourAt(page, 0.1, 0.55);
  const opening = await bank();
  await toggleTool(page, 'Build');
  await tap(page, hasTouch, 0.45, 0.5);
  await tap(page, hasTouch, 0.55, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await zoomOut(page, 4);
  await expect.poll(bank).not.toEqual(opening);
  await press(page, 'Fit');
  await expect.poll(bank).toEqual(opening);
});

test('enter is done with the member after a button was clicked', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Needs a keyboard.');
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.3, 0.5], [0.7, 0.5]);
  await press(page, 'Higher');
  await page.keyboard.press('Enter');
  await expect(done(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Build' })).toBeVisible();
});

test('a member can cross itself, and leaves a hole where it loops', async ({ page, hasTouch }) => {
  await zoomOut(page, 2);
  // Below where the menu at the last point comes, with its shadow.
  const middleColour = () => colourAt(page, 0.5, 0.455);
  const ground = await middleColour();
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.1, 0.5], [0.2, 0.6]);
  // Each bend goes between the last one and the end.
  await dragMouse(page, [0.15, 0.55], [0.8, 0.5]);
  await dragMouse(page, [0.5, 0.55], [0.8, 0.2]);
  await dragMouse(page, [0.5, 0.4], [0.2, 0.2]);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeVisible();
  // The middle of the loop is open, so pressing there deselects.
  await expect.poll(middleColour).toBe(ground);
  await tap(page, hasTouch, 0.5, 0.455);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeHidden();
});

test('a bend that turns straight back is taken back, and the player is told why', async ({
  page,
}) => {
  await toggleTool(page, 'Build');
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  await dragMouse(page, [0.2, 0.5], [0.8, 0.5]);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const straight = await settledCost(page);
  await dragMouse(page, [0.35, 0.5], [0.95, 0.5]);
  await expect(hint(page)).toHaveText(/turns back too sharply/);
  // Moving on does not take the reason away.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.move(0.4 * width, 0.25 * height, { steps: 4 });
  await page.waitForTimeout(300);
  await expect(hint(page)).toHaveText(/turns back too sharply/);
  await expect(cost(page)).toHaveText(straight);
  await expect(done(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
});

test('quick changes all count while the engine is slow', async ({ page, hasTouch }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/*.wasm', async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await drawAcross(page, hasTouch);
  await press(page, 'Higher');
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  await page.getByRole('combobox', { name: 'Material' }).selectOption('steel');
  release();
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await expect(page.getByText('Height 0.35 m', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Curve' })).toHaveValue('smooth');
  await expect(page.getByRole('combobox', { name: 'Material' })).toHaveValue('steel');
});

test('the row of tools gives way to the active one, and comes back', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const name of ['Build', 'Joint', 'Shape', 'Pattern', 'Trim', 'Select', 'Loads'] as const) {
    await press(page, name);
    await expect(activeTool(page)).toHaveText(name);
    for (const other of ['Build', 'Joint', 'Loads']) await expect(button(other)).toBeHidden();
    await expect(button('Undo')).toBeVisible();
    // What the tool offers is in the same bar.
    await expect(page.locator('.dock .toolbar:visible')).toHaveCount(1);
    await press(page, 'Back');
    await expect(activeTool(page)).toBeHidden();
    await expect(button(name)).toBeVisible();
  }
});

test('the keys follow when the row of tools changes', async ({ page }) => {
  const focused = (name: string) =>
    expect(page.getByRole('button', { name, exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Trim' }).focus();
  await page.keyboard.press('Enter');
  await focused('Back');
  await page.keyboard.press('Enter');
  await focused('Trim');
  // Undo keeps the keys, until there is nothing left to undo.
  await press(page, 'Pattern');
  await dragMouse(page, [0.2, 0.2], [0.8, 0.3]);
  await press(page, 'Fewer');
  await done(page).click();
  await page.getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.press('Enter');
  await expect(done(page)).toBeVisible();
  await focused('Undo');
  await page.keyboard.press('Enter');
  await focused('Pattern');
  await press(page, 'Redo');
  // What is removed takes its controls along.
  await page.getByRole('button', { name: 'Delete pattern' }).focus();
  await page.keyboard.press('Enter');
  await focused('Pattern');
  await press(page, 'Build');
  await dragMouse(page, [0.2, 0.3], [0.8, 0.3]);
  await page.getByRole('button', { name: 'Delete member' }).focus();
  await page.keyboard.press('Enter');
  await focused('Build');
});

test('every tool is left the same way, also once it has made or removed something', async ({
  page,
}) => {
  const tools = page.getByRole('button', { name: 'Build', exact: true });
  await toggleTool(page, 'Pattern');
  await dragMouse(page, [0.2, 0.3], [0.8, 0.4]);
  await expect(wayBack(page)).toHaveText('Done');
  await wayBack(page).click();
  await expect(tools).toBeVisible();
  await toggleTool(page, 'Select');
  await dragMouse(page, [0.4, 0.27], [0.4, 0.45]);
  await press(page, 'Delete selected');
  await expect(tools).toBeVisible();
  await toggleTool(page, 'Build');
  await expect(wayBack(page)).toHaveText('Back');
  await dragMouse(page, [0.2, 0.4], [0.8, 0.4]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expect(wayBack(page)).toHaveText('Done');
  await press(page, 'Delete member');
  await expect(tools).toBeVisible();
});
