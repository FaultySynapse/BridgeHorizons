import { expect, type Page, test } from '@playwright/test';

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

/** Average colour of a small patch in the middle of the view. */
async function centreColour(page: Page): Promise<string> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: width / 2 - 2, y: height / 2 - 2, width: 4, height: 4 };
  const png = (await page.screenshot({ clip })).toString('base64');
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
  await press(page, 'Draw');
  await expect(page.getByRole('button', { name: 'Done' })).toBeDisabled();
  await tap(page, hasTouch, 0.2, 0.5);
  await expect(hint(page)).toHaveText('Add the next point');
  await tap(page, hasTouch, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await press(page, 'Done');

  await expect(page.getByRole('button', { name: 'Draw' })).toBeVisible();
  await expect.poll(() => centreColour(page)).not.toBe(empty);
  const finished = await cost(page).textContent();

  for (let i = 0; i < 3; i++) await press(page, 'Undo');
  await expect(cost(page)).toHaveText('Cost $0');
  for (let i = 0; i < 3; i++) await press(page, 'Redo');
  await expect(cost(page)).toHaveText(finished ?? '');
});

test('a point follows the press and lands where it lifts', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch. Gesture unit tests cover it.');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await press(page, 'Draw');
  await tap(page, false, 0.3, 0.5);
  // Pressing on the first point alone would add nothing.
  await page.mouse.move(width * 0.3, height * 0.5);
  await page.mouse.down();
  await page.mouse.move(width * 0.7, height * 0.5, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Done' })).toBeEnabled();
});

test('dragging moves the view when not drawing', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch. Gesture unit tests cover it.');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await press(page, 'Draw');
  await tap(page, false, 0.4, 0.5);
  await tap(page, false, 0.6, 0.5);
  await press(page, 'Done');
  const drawn = await centreColour(page);
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2, height / 4, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => centreColour(page)).not.toBe(drawn);
  await expect(page.getByRole('button', { name: 'Draw' })).toBeVisible();
});

/** Draws a level member across the middle of the view, which leaves it selected. */
async function drawAcross(page: Page, hasTouch: boolean): Promise<void> {
  // Makes the grid fine enough that a point is always within reach of where it was placed.
  await zoomOut(page, 2);
  await press(page, 'Draw');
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

test('drags a point of the selected member', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Playwright cannot drag by touch. Unit tests cover it.');
  await drawAcross(page, hasTouch);
  const before = await cost(page).textContent();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.move(width * 0.8, height * 0.4);
  await page.mouse.down();
  await page.mouse.move(width * 0.6, height * 0.4, { steps: 4 });
  await page.mouse.up();
  await expect(cost(page)).not.toHaveText(before ?? '');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(before ?? '');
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
  await press(page, 'Draw');
  const before = await page.screenshot();
  await send('touchStart', [-30]);
  await send('touchStart', [-30, 30]);
  await send('touchMove', [-90, 90]);
  await send('touchEnd', []);
  await expect(hint(page)).toHaveText('Choose where the member starts');
  await expect.poll(async () => before.equals(await page.screenshot())).toBe(false);
});

test('fit keeps the member being drawn in view', async ({ page, hasTouch }) => {
  const nothing = await centreColour(page);
  await press(page, 'Draw');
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
  await press(page, 'Draw');
  for (const x of [0.3, 0.5, 0.7]) await tap(page, false, x, 0.5);
  await press(page, 'Undo');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Draw' })).toBeVisible();
});

test('a member can cross itself, and leaves a hole where it loops', async ({ page, hasTouch }) => {
  await zoomOut(page, 2);
  const ground = await centreColour(page);
  await press(page, 'Draw');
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
  expect(await centreColour(page)).toBe(ground);
  await tap(page, hasTouch, 0.5, 0.5);
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeHidden();
});

test('a curve that turns straight back cannot be finished until it is fixed', async ({
  page,
  hasTouch,
}) => {
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  await press(page, 'Draw');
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
  await expect(page.getByRole('button', { name: 'Draw' })).toBeVisible();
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
