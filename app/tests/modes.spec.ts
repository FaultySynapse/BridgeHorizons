import { expect, type Page, test } from '@playwright/test';
import { drawBridge, drawStrongBridge } from './drawing';

const mode = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Mode' }).getByRole('button', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cost = (page: Page) => page.getByText(/^Cost /);
const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });

async function click(page: Page, x: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(x * width, y * height);
}

test('starts in Build, and shows which mode is on', async ({ page }) => {
  await page.goto('./');
  await expect(mode(page, 'Build')).toHaveAttribute('aria-pressed', 'true');
  await mode(page, 'Check').click();
  await expect(mode(page, 'Check')).toHaveAttribute('aria-pressed', 'true');
  await expect(mode(page, 'Build')).toHaveAttribute('aria-pressed', 'false');
});

test('results of a design show in Check and Test only', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawBridge(page);
  await expect(layers(page)).toBeHidden();
  await mode(page, 'Check').click();
  await expect(layers(page)).toBeVisible();
  await mode(page, 'Test').click();
  await expect(layers(page)).toBeVisible();
  await mode(page, 'Build').click();
  await expect(layers(page)).toBeHidden();
});

test('a test gives way to own weight in Check, and comes back', async ({ page }) => {
  const playback = page.getByRole('region', { name: 'Playback' });
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  for (const [name, results, plays] of [
    ['Test', true, true],
    ['Check', true, false],
    ['Test', true, true],
    ['Build', false, false],
  ] as const) {
    await mode(page, name).click();
    await expect(layers(page)).toBeVisible({ visible: results });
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
  for (const name of ['Draw', 'Undo', 'Delete member']) {
    await expect(button(page, name)).toBeHidden();
  }
  await expect(button(page, 'Fit')).toBeVisible();
  await page.keyboard.press('Delete');

  // The member is still there, and still selected.
  await mode(page, 'Build').click();
  await expect(button(page, 'Delete member')).toBeVisible();
  await expect(cost(page)).toHaveText(before);
});

test('a height profile still being worked out does not land during a test', async ({ page }) => {
  // While `hold` is set, messages to the engine wait, so that its answer comes after the switch.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const waiting: (() => void)[] = [];
    let hold = false;
    Worker.prototype.postMessage = function (this: Worker, ...message: [unknown]) {
      if (hold) waiting.push(() => send.apply(this, message));
      else send.apply(this, message);
    };
    window.addEventListener('hold', () => {
      hold = true;
    });
    window.addEventListener('release', () => {
      hold = false;
      for (const run of waiting.splice(0)) run();
    });
  });
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const before = (await cost(page).textContent()) ?? '';
  await click(page, 0.5, 0.5);
  await page.evaluate(() => window.dispatchEvent(new Event('hold')));
  await page.getByRole('combobox', { name: 'Height profile' }).selectOption('arched');
  await mode(page, 'Test').click();
  await page.evaluate(() => window.dispatchEvent(new Event('release')));
  // Time for the profile, and then the new cost, to come back.
  await page.waitForTimeout(1000);
  await mode(page, 'Build').click();
  await expect(button(page, 'Redo')).toBeDisabled();
  await expect(cost(page)).toHaveText(before);
});

test('an unfinished member waits while the player looks at a test', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await button(page, 'Draw').click();
  await click(page, 0.2, 0.5);
  await click(page, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await mode(page, 'Test').click();
  await expect(cost(page)).toHaveText('Cost $0');
  await mode(page, 'Build').click();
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
    await mode(page, 'Check').click();
    await page.setViewportSize({ width, height });
    const layer = await layers(page).getByRole('button', { name: 'Stress' }).boundingBox();
    const hint = await page.locator('.hint').boundingBox();
    if (!layer || !hint) throw new Error('Not on screen');
    expect(layer.y + layer.height).toBeLessThanOrEqual(hint.y);
  });
}
