import { expect, type Page, test } from '@playwright/test';
import { drawBridge, drawStrongBridge, holdEngine, showStress } from './drawing';

const mode = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Mode' }).getByRole('button', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cost = (page: Page) => page.getByText(/^Cost /);
const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });

async function click(page: Page, x: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(x * width, y * height);
}

test('starts in Design, and shows which mode is on', async ({ page }) => {
  await page.goto('./');
  await expect(mode(page, 'Design')).toHaveAttribute('aria-pressed', 'true');
  await mode(page, 'Test').click();
  await expect(mode(page, 'Test')).toHaveAttribute('aria-pressed', 'true');
  await expect(mode(page, 'Design')).toHaveAttribute('aria-pressed', 'false');
});

test('results of a design show with the load tool, and stay until they are closed', async ({
  page,
}) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawBridge(page);
  await expect(layers(page)).toBeHidden();
  await button(page, 'Loads').click();
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  await button(page, 'Joint').click();
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  await mode(page, 'Test').click();
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  // A test always has them.
  await expect(button(page, 'Close layers')).toBeHidden();
  await mode(page, 'Design').click();
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  await button(page, 'Close layers').click();
  await expect(layers(page)).toBeHidden();
  // Only that tool goes with them.
  await expect(button(page, 'Joint')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Loads').click();
  await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
  await button(page, 'Close layers').click();
  await expect(button(page, 'Loads')).toHaveAttribute('aria-pressed', 'false');
  await expect(layers(page)).toBeHidden();
});

test('a test gives way to own weight, and comes back', async ({ page }) => {
  const playback = page.getByRole('region', { name: 'Playback' });
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await showStress(page);
  for (const [name, plays] of [
    ['Test', true],
    ['Design', false],
    ['Test', true],
    ['Design', false],
  ] as const) {
    await mode(page, name).click();
    await expect(layers(page).getByRole('button', { name: 'Stress' })).toBeVisible();
    await expect(playback).toBeVisible({ visible: plays });
  }
});

test('a design cannot change during a test', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const before = (await cost(page).textContent()) ?? '';
  await click(page, 0.5, 0.5);
  await expect(button(page, 'Delete member')).toBeVisible();

  await mode(page, 'Test').click();
  for (const name of ['Build', 'Undo', 'Delete member']) {
    await expect(button(page, name)).toBeHidden();
  }
  await expect(button(page, 'Fit')).toBeVisible();
  await page.keyboard.press('Delete');

  // The member is still there, and still selected.
  await mode(page, 'Design').click();
  await expect(button(page, 'Delete member')).toBeVisible();
  await expect(cost(page)).toHaveText(before);
});

test('a height profile still being worked out does not land during a test', async ({ page }) => {
  const engine = await holdEngine(page);
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const before = (await cost(page).textContent()) ?? '';
  await click(page, 0.5, 0.5);
  await engine.hold();
  await page.getByRole('combobox', { name: 'Height profile' }).selectOption('arched');
  await mode(page, 'Test').click();
  await engine.release();
  // Time for the profile, and then the new cost, to come back.
  await page.waitForTimeout(1000);
  await mode(page, 'Design').click();
  await expect(button(page, 'Redo')).toBeDisabled();
  await expect(cost(page)).toHaveText(before);
});

test('an unfinished member waits while the player looks at a test', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await button(page, 'Build').click();
  await click(page, 0.2, 0.5);
  await click(page, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await mode(page, 'Test').click();
  await expect(cost(page)).toHaveText('Cost $0');
  await mode(page, 'Design').click();
  await button(page, 'Done').click();
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
});

test('the switch stays in place when the cost grows', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  const before = await mode(page, 'Test').boundingBox();
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$\d{3},/);
  expect(await mode(page, 'Test').boundingBox()).toEqual(before);
});

for (const [width, height] of [
  [667, 375],
  [320, 568],
] as const) {
  test(`the layer switches stay clear of the buttons at ${width}×${height}`, async ({ page }) => {
    await page.goto('./');
    await expect(cost(page)).toHaveText('Cost $0');
    await drawBridge(page);
    await expect(button(page, 'Delete member')).toBeVisible();
    await showStress(page);
    await click(page, 0.25, 0.5);
    await expect(button(page, 'Delete member')).toBeVisible();
    await page.setViewportSize({ width, height });
    const layer = await layers(page).getByRole('button', { name: 'Stress' }).boundingBox();
    const hint = await page.locator('.hint').boundingBox();
    if (!layer || !hint) throw new Error('Not on screen');
    expect(layer.y + layer.height).toBeLessThanOrEqual(hint.y);
  });
}
