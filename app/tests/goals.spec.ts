import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  draw,
  drawBridge,
  drawStrongBridge,
  openWithTruck,
  press,
  startBeforeHeavyLoad,
  startWith,
  thicken,
  wholeTest,
} from './drawing';

const goals = (page: Page) => page.getByRole('region', { name: 'Scenario', exact: true });
const verdict = (page: Page) => page.locator('.verdict');
const timeline = (page: Page) => page.getByRole('slider', { name: 'Time' });
/** What the list says of the line with this text. */
const mark = (page: Page, text: RegExp) =>
  goals(page).getByRole('listitem').filter({ hasText: text }).getByRole('img');

/** Runs the whole test and stops at its end. */
async function runTest(page: Page): Promise<void> {
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await page.keyboard.press('Escape');
  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  await wholeTest(page);
  await timeline(page).press('End');
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('says while building what the design rules out', async ({ page }) => {
  await press(page, 'Scenario');
  await expect(mark(page, /timber/)).toHaveAccessibleName('open');
  await press(page, 'Scenario');
  await drawStrongBridge(page);
  await press(page, 'Scenario');
  await expect(mark(page, /timber/)).toHaveAccessibleName('missed');
  await expect(mark(page, /\$850/)).toHaveAccessibleName('missed');
  // Steel is bolted to the concrete banks until the player chooses otherwise.
  await expect(mark(page, /bolted/)).toHaveAccessibleName('missed');
  await expect(mark(page, /stress/)).toHaveAccessibleName('open');
  await expect(mark(page, /across/)).toHaveAccessibleName('open');
  // Undo makes it unfinished again, and Escape drops it.
  await press(page, 'Undo');
  await page.keyboard.press('Escape');
  await expect(mark(page, /timber/)).toHaveAccessibleName('open');
});

test('says while building that the bridge is in the way of what passes below', async ({ page }) => {
  await openWithTruck(page);
  const note = page.getByText('The bridge is in the way of the traffic below');
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect(note).toBeHidden();
  await draw(page, 0.4, 0.6, 0.56);
  await expect(note).toBeVisible();
  await page.keyboard.press('Escape');
  await press(page, 'Scenario');
  await expect(mark(page, /room for the traffic/)).toHaveAccessibleName('missed');
  await press(page, 'Scenario');
  await press(page, 'Undo');
  await expect(note).toBeHidden();
});

test('a bridge that carries the vehicle passes, once playback gets there', async ({ page }) => {
  await drawStrongBridge(page);
  await runTest(page);
  await expect(verdict(page)).toHaveText(/^Passed, with 1 of 5 achievements/);
  await expect(mark(page, /across/)).toHaveAccessibleName('done');
  await expect(mark(page, /stress/)).toHaveAccessibleName('done');
  // Going back takes the verdict away again.
  await timeline(page).fill('2');
  await expect(verdict(page)).toBeHidden();
  await expect(goals(page).getByText('Passed')).toBeVisible();
  await expect(mark(page, /across/)).toHaveAccessibleName('open');
  await press(page, 'Design');
  await expect(verdict(page)).toBeHidden();
});

test('what a test earned is kept for other designs and the next visit', async ({ page }) => {
  const line = (text: RegExp) => goals(page).getByRole('listitem').filter({ hasText: text });
  await drawStrongBridge(page);
  await press(page, 'Scenario');
  await expect(goals(page).getByText('Earned')).toHaveCount(0);
  await runTest(page);
  await expect(goals(page).getByText('Passed')).toBeVisible();
  await expect(line(/stress/)).toContainText('Earned');
  await expect(line(/timber/)).not.toContainText('Earned');
  await expect(line(/stress/).locator('.medal[data-earned]')).toBeVisible();
  await expect(goals(page).locator('.medal[data-earned]')).toHaveCount(1);

  await page.reload();
  // The design is still there. Take it away.
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await press(page, 'Undo');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await press(page, 'Scenario');
  await expect(goals(page).getByText('Passed')).toBeVisible();
  await expect(line(/stress/)).toContainText('Earned');
  // The new design still has to earn it for itself.
  await expect(mark(page, /stress/)).toHaveAccessibleName('open');
  await expect(goals(page).getByText('Earned')).toHaveCount(1);
});

test('opens by itself when a test adds something, and points that out for a while', async ({
  page,
}) => {
  const fresh = goals(page).locator('[data-new]');
  await startBeforeHeavyLoad(page);
  await page.reload();
  await drawBridge(page, 'timber');
  await expect(goals(page)).toBeHidden();
  await runTest(page);
  await expect(goals(page)).toBeVisible();
  const others = page.getByRole('button', { name: 'All scenarios', exact: true });
  await expect(others).toHaveCSS('background-color', 'rgb(246, 196, 69)');
  // The way to the other scenarios, the goal and two achievements.
  await expect(fresh).toHaveText([/All scenarios/, /Goal.*Passed/, /Earned/, /Earned/]);
  await expect(fresh).toHaveCount(0, { timeout: 15_000 });
  await expect(others).toHaveCSS('background-color', 'rgb(11, 102, 68)');
  await expect(goals(page)).toBeVisible();
  // The same again is nothing new.
  await press(page, 'Scenario');
  await press(page, 'Design');
  await runTest(page);
  await expect(verdict(page)).toHaveText(/^Passed/);
  await expect(goals(page)).toBeHidden();
});

test('points out only the achievement that is new, in place of the cost', async ({ page }) => {
  await startWith(page, { 'first-crossing': ['thrifty', 'timber'] });
  await page.reload();
  await drawStrongBridge(page);
  await page.getByRole('button', { name: /^Cost / }).click();
  await runTest(page);
  await expect(goals(page).locator('[data-new]')).toHaveText([/stress.*Earned/]);
  await expect(page.locator('.cost-panel')).toBeHidden();
});

for (const [width, height] of [
  [320, 568],
  [667, 375],
] as const) {
  test(`scrolls to a new achievement at ${width}×${height}`, async ({ page }) => {
    await startWith(page, { 'first-crossing': ['thrifty', 'timber'] });
    await page.reload();
    await drawStrongBridge(page);
    await page.setViewportSize({ width, height });
    await runTest(page);
    const fresh = goals(page).locator('li[data-new]');
    await expect(fresh).toBeVisible();
    const row = await fresh.boundingBox();
    const list = await goals(page).boundingBox();
    if (!row || !list) throw new Error('Not shown');
    expect(row.y).toBeGreaterThanOrEqual(list.y);
    expect(row.y + row.height).toBeLessThanOrEqual(list.y + list.height);
  });
}

test('opens out from under its button, and follows it', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Scenario', exact: true });
  const left = async (what: Locator) => (await what.boundingBox())?.x ?? Number.NaN;
  await press(page, 'Scenario');
  for (const [width, height] of [
    [1280, 720],
    [390, 760],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => Math.abs((await left(goals(page))) - (await left(button))))
      .toBeLessThan(1);
    const post = await page.locator('.drawer-post').boundingBox();
    const list = await goals(page).boundingBox();
    const from = await button.boundingBox();
    if (!post || !list || !from) throw new Error('Not shown');
    expect(post.y).toBeCloseTo(from.y + from.height, 0);
    expect(post.y + post.height).toBeCloseTo(list.y, 0);
  }
  await press(page, 'Scenario');
  await expect(page.locator('.drawer-post')).toBeHidden();
});

for (const [motion, name] of [
  ['no-preference', 'unfold'],
  ['reduce', 'appear'],
] as const) {
  test(`opens with the animation "${name}" where the player's choice is ${motion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await press(page, 'Scenario');
    expect(await goals(page).evaluate((list) => getComputedStyle(list).animationName)).toBe(name);
  });
}

test('nothing is kept before playback shows it', async ({ page }) => {
  await drawStrongBridge(page);
  await press(page, 'Scenario');
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await press(page, 'Test');
  await press(page, 'Pause');
  const end = await wholeTest(page);
  await timeline(page).fill('2');
  await expect(goals(page).getByText(/Passed|Earned/)).toHaveCount(0);
  await timeline(page).fill(end);
  await expect(goals(page).getByText(/Passed|Earned/)).toHaveCount(2);
});

test('a bridge that drops the vehicle does not pass', async ({ page }) => {
  await drawBridge(page);
  await runTest(page);
  await expect(verdict(page)).toHaveText('Not passed: The vehicle fell');
  await press(page, 'Scenario');
  await expect(mark(page, /across/)).toHaveAccessibleName('missed');
  await expect(mark(page, /stress/)).toHaveAccessibleName('missed');
  await expect(goals(page).getByText('Passed')).toHaveCount(0);
});

test('a bridge over budget holds in the test, but does not pass', async ({ page }) => {
  const cross = page.getByRole('img', { name: 'Over budget' });
  await drawStrongBridge(page);
  await expect(page.getByText(/^of \$9.000$/)).toBeVisible();
  await expect(cross).toBeHidden();
  await thicken(page);
  // Known before any test.
  await expect(cross).toBeVisible();
  await press(page, 'Scenario');
  await expect(mark(page, /budget/)).toHaveAccessibleName('missed');
  await expect(mark(page, /across/)).toHaveAccessibleName('open');
  await press(page, 'Scenario');
  await runTest(page);
  await expect(verdict(page)).toHaveText(/^Not passed: \$[\d,]+ over budget$/);
  await press(page, 'Scenario');
  await expect(mark(page, /across/)).toHaveAccessibleName('done');
  await expect(goals(page).getByText(/Passed|Earned/)).toHaveCount(0);
});

test('the list and the verdict fit on a narrow phone', async ({ page }) => {
  await startBeforeHeavyLoad(page);
  await page.reload();
  await drawStrongBridge(page);
  await runTest(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const button = await page.getByRole('button', { name: 'Scenario', exact: true }).boundingBox();
  const layers = await page.getByRole('region', { name: 'Layers' }).boundingBox();
  // Beside each other, so that the button takes no height from the view.
  if (!button || !layers) throw new Error('Not shown');
  expect(button.x + button.width).toBeLessThanOrEqual(layers.x);
  const controls = await page.getByRole('region', { name: 'Playback' }).boundingBox();
  const list = await goals(page).boundingBox();
  await expect(verdict(page).getByRole('link', { name: 'Next: Heavy load' })).toBeVisible();
  const line = await verdict(page).boundingBox();
  if (!controls || !list || !line) throw new Error('Not shown');
  expect(list.x + list.width).toBeLessThanOrEqual(320);
  expect(list.y + list.height).toBeLessThan(line.y);
  expect(line.x).toBeGreaterThanOrEqual(0);
  expect(line.y + line.height).toBeLessThanOrEqual(controls.y);
});

test('the layers do not cover the verdict on a phone held sideways', async ({ page }) => {
  await startBeforeHeavyLoad(page);
  await page.reload();
  await drawStrongBridge(page);
  await runTest(page);
  await expect(verdict(page).getByRole('link', { name: 'Next: Heavy load' })).toBeVisible();
  for (const [width, height] of [
    [568, 320],
    [740, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    const line = await verdict(page).boundingBox();
    const layers = await page.getByRole('region', { name: 'Layers' }).boundingBox();
    if (!line || !layers) throw new Error('Not shown');
    expect(line.x + line.width).toBeLessThanOrEqual(layers.x);
  }
});

test('the verdict does not move the controls for playback on phones', async ({ page }) => {
  await startBeforeHeavyLoad(page);
  await page.reload();
  await drawStrongBridge(page);
  await runTest(page);
  const controls = page.getByRole('region', { name: 'Playback' });
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 844],
    [568, 320],
    [734, 340],
    [932, 430],
  ] as const) {
    await page.setViewportSize({ width, height });
    await timeline(page).fill('1');
    await expect(verdict(page)).toBeHidden();
    const before = await controls.boundingBox();
    await timeline(page).press('End');
    await expect(verdict(page)).toBeVisible();
    expect.soft(await controls.boundingBox(), `${width}×${height}`).toEqual(before);
    await expect(controls.getByRole('button', { name: 'Fit' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('link', { name: /^Next: / })).toBeInViewport({ ratio: 1 });
  }
});

test('the buttons at the top stay in one row with a large budget on a phone held sideways', async ({
  page,
}) => {
  await startWith(page, { 'soft-banks': [], 'rolling-valley': [] });
  await page.setViewportSize({ width: 734, height: 340 });
  await page.goto('./?scenario=mud-flats');
  await expect(page.getByText('of $16,000', { exact: true })).toBeVisible();
  const first = await page.getByRole('button', { name: 'Scenario', exact: true }).boundingBox();
  const last = await page.locator('.manual-button').boundingBox();
  expect(last?.y).toBe(first?.y);
});

test('shows which button the keys are on', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  for (const name of ['Scenario', 'Design', 'Build']) {
    const button = page.getByRole('button', { name, exact: true });
    const outline = () => button.evaluate((element) => getComputedStyle(element).outline);
    const before = await outline();
    // Only keys show it, not a press.
    await page.keyboard.press('Shift');
    await button.focus();
    expect(await outline(), name).not.toBe(before);
  }
});
