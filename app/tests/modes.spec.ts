import { expect, type Page, test } from '@playwright/test';
import {
  drawBridge,
  drawStrongBridge,
  drawThickBridge,
  holdEngine,
  results,
  settledCost,
  showStress,
  toggleTool,
} from './drawing';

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

/** Holds every animation that a script starts at its beginning. */
async function holdAnimations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...how) {
      const animation = animate.apply(this, how);
      animation.pause();
      return animation;
    };
  });
}

/** Where the white plate of the switch is across the screen: its left and right edge. */
const plate = (page: Page) =>
  page.locator('.modes [aria-pressed="true"]').evaluate((button) => {
    const { left, right } = button.getBoundingClientRect();
    const style = getComputedStyle(button, '::before');
    return [left + Number.parseFloat(style.left), right - Number.parseFloat(style.right)];
  });

/** Moves the plate to that many milliseconds after it began to slide. */
const slideTo = (page: Page, time: number) =>
  page.locator('.modes').evaluate((group, now) => {
    const slides = group
      .getAnimations({ subtree: true })
      .filter(({ effect }) => (effect as KeyframeEffect).pseudoElement === '::before');
    for (const slide of slides) slide.currentTime = now;
    return slides.length;
  }, time);

function expectNear(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  for (const [i, value] of expected.entries()) expect(actual[i]).toBeCloseTo(value, 0);
}

test('the switch slides to the new mode, also from halfway', async ({ page }) => {
  await holdAnimations(page);
  await page.goto('./');
  const design = await plate(page);
  await mode(page, 'Test').click();
  expectNear(await plate(page), design);
  expect(await slideTo(page, 100)).toBe(1);
  const halfway = await plate(page);
  expect(halfway[0]).toBeGreaterThan((design[0] ?? 0) + 5);
  await mode(page, 'Design').click();
  expectNear(await plate(page), halfway);
  expect(await slideTo(page, 200)).toBe(1);
  expectNear(await plate(page), design);
});

test('the switch jumps for players who ask for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await holdAnimations(page);
  await page.goto('./');
  await mode(page, 'Test').click();
  await expect(mode(page, 'Test')).toHaveAttribute('aria-pressed', 'true');
  expect(await slideTo(page, 0)).toBe(0);
});

test('the view fades from one mode to the other, and into the test', async ({ page }) => {
  await holdAnimations(page);
  const engine = await holdEngine(page);
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const cover = page.locator('.dissolve');
  const expectFade = async () => {
    await expect(cover).toBeVisible();
    await cover.evaluate((element) => {
      for (const animation of element.getAnimations()) animation.finish();
    });
    await expect(cover).toBeHidden();
  };
  await expect(cover).toBeHidden();
  await engine.hold();
  await mode(page, 'Test').click();
  await expectFade();
  await engine.release();
  await expect(page.getByRole('region', { name: 'Playback' })).toBeVisible();
  await expectFade();
  await mode(page, 'Design').click();
  await expectFade();
  // A press on the view ends it, so that nothing covers what the player drags.
  // The test itself has to wait, because it would fade in as well.
  await engine.hold();
  await mode(page, 'Test').click();
  await expect(cover).toBeVisible();
  await click(page, 0.5, 0.3);
  await expect(cover).toBeHidden();
});

test('the controls of a mode fade in with it', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  await page.evaluate(() => {
    document.addEventListener('animationstart', ({ target }) => {
      const { className } = target as HTMLElement;
      document.body.dataset.appeared = `${document.body.dataset.appeared ?? ''} ${className}`;
    });
  });
  const body = page.locator('body');
  await mode(page, 'Test').click();
  await expect(body).toHaveAttribute('data-appeared', /playback/);
  await expect(body).not.toHaveAttribute('data-appeared', /tools/);
  await mode(page, 'Design').click();
  await expect(body).toHaveAttribute('data-appeared', /tools/);
});

test('the layers are always in view, and only the player switches them', async ({ page }) => {
  const stress = layers(page).getByRole('button', { name: 'Stress' });
  const expectStress = async (on: boolean) => {
    await expect(stress).toBeVisible();
    await expect(stress).toHaveAttribute('aria-pressed', String(on));
  };
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await expectStress(false);
  await drawBridge(page);
  for (const on of [false, true]) {
    if (on) await stress.click();
    for (const tool of ['Loads', 'Joint'] as const) {
      await toggleTool(page, tool);
      await expectStress(on);
      await expect(results(page)).toBeVisible({ visible: on || tool === 'Loads' });
    }
    await mode(page, 'Test').click();
    await expect(page.getByRole('region', { name: 'Playback' })).toBeVisible();
    await expectStress(on);
    await mode(page, 'Design').click();
    await expectStress(on);
    await toggleTool(page, 'Joint');
  }
  await expect(results(page)).toBeVisible();
  // What the player switches during a test stays as well.
  await mode(page, 'Test').click();
  await stress.click();
  await mode(page, 'Design').click();
  await expectStress(false);
  await expect(results(page)).toBeHidden();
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
    await expect(results(page)).toBeVisible();
    await expect(playback).toBeVisible({ visible: plays });
  }
});

test('a design cannot change during a test', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await drawStrongBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
  const before = await settledCost(page);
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
  const before = await settledCost(page);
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

test('the start of a member waits while the player looks at a test', async ({ page }) => {
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  await button(page, 'Build').click();
  await click(page, 0.2, 0.5);
  await mode(page, 'Test').click();
  await click(page, 0.8, 0.5);
  await mode(page, 'Design').click();
  await expect(cost(page)).toHaveText('Cost $0');
  await click(page, 0.8, 0.5);
  await expect(cost(page)).toHaveText(/^Cost \$[1-9]/);
});

test('the switch stays in place when the cost grows', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('./');
  await expect(cost(page)).toHaveText('Cost $0');
  const before = await mode(page, 'Test').boundingBox();
  await drawThickBridge(page);
  await expect(cost(page)).toHaveText(/^Cost \$\d{2},/);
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
