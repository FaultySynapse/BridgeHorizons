import { expect, type Page, test } from '@playwright/test';
import {
  draw,
  drawBridge,
  drawStrongBridge,
  openWithTruck,
  press,
  thicken,
  wholeTest,
} from './drawing';

const goals = (page: Page) => page.getByRole('region', { name: 'Goals' });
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
  await press(page, 'Goals');
  await expect(mark(page, /timber/)).toHaveAccessibleName('open');
  await press(page, 'Goals');
  await drawStrongBridge(page);
  await press(page, 'Goals');
  await expect(mark(page, /timber/)).toHaveAccessibleName('missed');
  await expect(mark(page, /\$1/)).toHaveAccessibleName('missed');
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
  await press(page, 'Goals');
  await expect(mark(page, /room for the traffic/)).toHaveAccessibleName('missed');
  await press(page, 'Goals');
  await press(page, 'Undo');
  await expect(note).toBeHidden();
});

test('a bridge that carries the vehicle passes, once playback gets there', async ({ page }) => {
  await drawStrongBridge(page);
  await runTest(page);
  await expect(verdict(page)).toHaveText('Passed, with 1 of 5 achievements');
  await press(page, 'Goals');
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
  await press(page, 'Goals');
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
  await press(page, 'Goals');
  await expect(goals(page).getByText('Passed')).toBeVisible();
  await expect(line(/stress/)).toContainText('Earned');
  // The new design still has to earn it for itself.
  await expect(mark(page, /stress/)).toHaveAccessibleName('open');
  await expect(goals(page).getByText('Earned')).toHaveCount(1);
});

test('nothing is kept before playback shows it', async ({ page }) => {
  await drawStrongBridge(page);
  await press(page, 'Goals');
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
  await expect(verdict(page)).toHaveText('Not passed: A vehicle fell');
  await press(page, 'Goals');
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
  await press(page, 'Goals');
  await expect(mark(page, /budget/)).toHaveAccessibleName('missed');
  await expect(mark(page, /across/)).toHaveAccessibleName('open');
  await press(page, 'Goals');
  await runTest(page);
  await expect(verdict(page)).toHaveText(/^Not passed: \$[\d,]+ over budget$/);
  await press(page, 'Goals');
  await expect(mark(page, /across/)).toHaveAccessibleName('done');
  await expect(goals(page).getByText(/Passed|Earned/)).toHaveCount(0);
});

test('the list and the verdict fit on a narrow phone', async ({ page }) => {
  await drawStrongBridge(page);
  await runTest(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const button = await page.getByRole('button', { name: 'Goals' }).boundingBox();
  const layers = await page.getByRole('region', { name: 'Layers' }).boundingBox();
  // Beside each other, so that the button takes no height from the view.
  if (!button || !layers) throw new Error('Not shown');
  expect(button.x + button.width).toBeLessThanOrEqual(layers.x);
  await press(page, 'Goals');
  const controls = await page.getByRole('region', { name: 'Playback' }).boundingBox();
  const list = await goals(page).boundingBox();
  const line = await verdict(page).boundingBox();
  if (!controls || !list || !line) throw new Error('Not shown');
  expect(list.x + list.width).toBeLessThanOrEqual(320);
  expect(list.y + list.height).toBeLessThan(line.y);
  expect(line.x).toBeGreaterThanOrEqual(0);
  expect(line.y + line.height).toBeLessThanOrEqual(controls.y);
});

test('the layers do not cover the verdict on a phone held sideways', async ({ page }) => {
  await drawStrongBridge(page);
  await runTest(page);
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

test('shows which button the keys are on', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  for (const name of ['Goals', 'Design', 'Build']) {
    const button = page.getByRole('button', { name, exact: true });
    const outline = () => button.evaluate((element) => getComputedStyle(element).outline);
    const before = await outline();
    // Only keys show it, not a press.
    await page.keyboard.press('Shift');
    await button.focus();
    expect(await outline(), name).not.toBe(before);
  }
});
