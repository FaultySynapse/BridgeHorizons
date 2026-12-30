import { expect, type Page, test } from '@playwright/test';
import { screenshot, startDrag } from './drawing';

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

test('draws a member, then undoes and redoes it', async ({ page, hasTouch }) => {
  const empty = await centreColour(page);
  await press(page, 'Build');
  await expect(page.getByRole('button', { name: 'Done' })).toBeDisabled();
  await tap(page, hasTouch, 0.2, 0.5);
  await expect(hint(page)).toHaveText('Add the next point');
  await tap(page, hasTouch, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await press(page, 'Done');

  await expect(page.getByRole('button', { name: 'Build' })).toBeVisible();
  await expect.poll(() => centreColour(page)).not.toBe(empty);
  const finished = await cost(page).textContent();

  for (let i = 0; i < 3; i++) await press(page, 'Undo');
  await expect(cost(page)).toHaveText('Cost $0');
  for (let i = 0; i < 3; i++) await press(page, 'Redo');
  await expect(cost(page)).toHaveText(finished ?? '');
});

test('a point follows the press and lands where it lifts', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await press(page, 'Build');
  await tap(page, hasTouch, 0.3, 0.5);
  // Pressing on the first point alone would add nothing.
  const drag = await startDrag(page, hasTouch, 0.3, 0.5);
  await drag.to(0.7, 0.5);
  await drag.lift();
  await expect(page.getByRole('button', { name: 'Done' })).toBeEnabled();
});

test('dragging moves the view when not drawing', async ({ page, browserName, hasTouch }) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await press(page, 'Build');
  await tap(page, hasTouch, 0.4, 0.5);
  await tap(page, hasTouch, 0.6, 0.5);
  await press(page, 'Done');
  const drawn = await centreColour(page);
  const finished = await cost(page).textContent();
  // Away from the member, which has a dot in the middle to add a point, and from the toolbar, which
  // is taller where letters are wide.
  const drag = await startDrag(page, hasTouch, 0.5, 0.6);
  await drag.to(0.5, 0.35);
  await drag.lift();
  await expect.poll(() => centreColour(page)).not.toBe(drawn);
  await expect(cost(page)).toHaveText(finished ?? '');
  await expect(page.getByRole('button', { name: 'Build' })).toBeVisible();
});

/** Draws a level member across the middle of the view, which leaves it selected. */
async function drawAcross(page: Page, hasTouch: boolean): Promise<void> {
  // Makes the grid fine enough that a point is always within reach of where it was placed.
  await zoomOut(page, 2);
  await press(page, 'Build');
  await tap(page, hasTouch, 0.2, 0.4);
  await tap(page, hasTouch, 0.8, 0.4);
  await press(page, 'Done');
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeVisible();
}

test('adjusts the heights of a member and of one point', async ({ page, hasTouch }) => {
  await drawAcross(page, hasTouch);
  await expect(page.getByText('Height 1 m', { exact: true })).toBeVisible();
  const before = await cost(page).textContent();
  await press(page, 'Higher');
  await press(page, 'Higher');
  await expect(page.getByText('Height 1.5 m', { exact: true })).toBeVisible();
  await expect(cost(page)).not.toHaveText(before ?? '');

  await tap(page, hasTouch, 0.8, 0.4);
  await press(page, 'Lower');
  await expect(page.getByText('Point height 1.25 m')).toBeVisible();
  for (let i = 0; i < 3; i++) await press(page, 'Undo');
  await expect(cost(page)).toHaveText(before ?? '');
});

test('fills in the heights from a profile', async ({ page, hasTouch }) => {
  await drawAcross(page, hasTouch);
  const constant = await cost(page).textContent();
  const profile = page.getByRole('combobox', { name: 'Height profile' });
  await profile.selectOption('Arched');
  await expect(page.getByText('Height 0.5 to 1 m', { exact: true })).toBeVisible();
  await expect(cost(page)).not.toHaveText(constant ?? '');
  await expect(profile).toHaveValue('arched');
  // An arch gave the member a point in the middle, where it is slender.
  await tap(page, hasTouch, 0.5, 0.4);
  await expect(page.getByText('Point height 0.5 m')).toBeVisible();

  await profile.selectOption('Constant');
  await expect(cost(page)).toHaveText(constant ?? '');
  await press(page, 'Undo');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(constant ?? '');
  await expect(page.getByText('Height 1 m', { exact: true })).toBeVisible();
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
  await tap(page, hasTouch, 0.5, 0.15);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeHidden();
  await tap(page, hasTouch, 0.5, 0.4);
  const concrete = await cost(page).textContent();
  await page.getByRole('combobox', { name: 'Material' }).selectOption('steel');
  await expect(cost(page)).not.toHaveText(concrete ?? '');
  await press(page, 'Delete member');
  await expect(cost(page)).toHaveText('Cost $0');
});

test('drags a point of the selected member', async ({ page, browserName, hasTouch }) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await drawAcross(page, hasTouch);
  const before = await cost(page).textContent();
  const drag = await startDrag(page, hasTouch, 0.8, 0.4);
  await drag.to(0.6, 0.4);
  await drag.lift();
  await expect(cost(page)).not.toHaveText(before ?? '');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(before ?? '');
});

test('drags small dots to bend a member and to extend it', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await press(page, 'Build');
  // At first, 33.6 m fit across the middle of the view, and the ground is level with it.
  const across = (x: number) => 0.5 + x / 33.6;
  for (const x of [-8, 8]) await tap(page, hasTouch, across(x), 0.5);
  await press(page, 'Done');
  await seeDot(page, across(0), 0.5);
  const remove = page.getByRole('button', { name: 'Delete point' });
  await expect(remove).toBeDisabled();
  const straight = await cost(page).textContent();
  const drag = await startDrag(page, hasTouch, across(0), 0.5);
  await drag.to(across(0), 0.35);
  await expect(page.getByText(/^Point height/)).toBeVisible();
  await drag.lift();
  await expect(cost(page)).not.toHaveText(straight ?? '');
  await expect(hint(page)).toHaveText(/drag a dot/);
  await expect(page.getByText(/^Point height/)).toBeVisible();
  // The new point is selected, so one press takes it away again.
  await remove.click();
  await expect(cost(page)).toHaveText(straight ?? '');

  // The dot past the end is 2 m from it.
  await seeDot(page, across(10), 0.5);
  const longer = await startDrag(page, hasTouch, across(10), 0.5);
  await longer.to(across(13), 0.5);
  await longer.lift();
  await expect(cost(page)).not.toHaveText(straight ?? '');
  await expect(remove).toBeEnabled();
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(straight ?? '');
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
  await press(page, 'Build');
  const before = await screenshot(page);
  await send('touchStart', [-30]);
  await send('touchStart', [-30, 30]);
  await send('touchMove', [-90, 90]);
  await send('touchEnd', []);
  await expect(hint(page)).toHaveText('Choose where the member starts');
  await expect.poll(async () => before.equals(await screenshot(page))).toBe(false);
});

test('fit keeps the member being drawn in view', async ({ page, hasTouch }) => {
  const nothing = await centreColour(page);
  await press(page, 'Build');
  // Zoom out, so that the points land outside the area shown when there is nothing to fit.
  await zoomOut(page, 4);
  await tap(page, hasTouch, 0.75, 0.2);
  await tap(page, hasTouch, 0.95, 0.2);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await press(page, 'Fit');
  // Let the fitted view reach the screen, so that the old view cannot pass the check.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
  // The member is alone in the view, so fitting puts it in the middle.
  expect(await centreColour(page)).not.toBe(nothing);
});

test('enter finishes the member after a button was clicked', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Needs a keyboard.');
  await press(page, 'Build');
  for (const x of [0.3, 0.5, 0.7]) await tap(page, false, x, 0.5);
  await press(page, 'Undo');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Build' })).toBeVisible();
});

test('a member can cross itself, and leaves a hole where it loops', async ({ page, hasTouch }) => {
  await zoomOut(page, 2);
  const ground = await centreColour(page);
  await press(page, 'Build');
  for (const [x, y] of [
    [0.1, 0.65],
    [0.8, 0.65],
    [0.8, 0.35],
    [0.2, 0.35],
    [0.2, 0.75],
  ] as const) {
    await tap(page, hasTouch, x, y);
  }
  await expect(hint(page)).toHaveText('Add more points, or press Done');
  await press(page, 'Done');
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeVisible();
  // The middle of the loop is open, so pressing there deselects.
  await expect.poll(() => centreColour(page)).toBe(ground);
  await tap(page, hasTouch, 0.5, 0.5);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeHidden();
});

test('a curve that turns straight back cannot be finished until it is fixed', async ({
  page,
  hasTouch,
}) => {
  await press(page, 'Build');
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  await tap(page, hasTouch, 0.2, 0.5);
  await tap(page, hasTouch, 0.8, 0.5);
  await expect(hint(page)).toHaveText('Add more points, or press Done');
  await tap(page, hasTouch, 0.5, 0.5);
  await expect(hint(page)).toHaveText(/turns back too sharply/);
  await press(page, 'Done');
  await expect(hint(page)).toHaveText(/turns back too sharply/);

  await press(page, 'Undo');
  await expect(hint(page)).toHaveText('Add more points, or press Done');
  await press(page, 'Done');
  await expect(page.getByRole('button', { name: 'Build' })).toBeVisible();
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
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
  await expect(page.getByText('Height 1.25 m', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Curve' })).toHaveValue('smooth');
  await expect(page.getByRole('combobox', { name: 'Material' })).toHaveValue('steel');
});
