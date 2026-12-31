import { expect, type Page, test } from '@playwright/test';
import {
  draw,
  drawBridge,
  drawn,
  drawStrongBridge,
  holdEngine,
  isPurpleAt,
  press as pressButton,
  slowTest,
  testing,
  thicken,
  toggleTool,
  wholeTest,
} from './drawing';

const playback = (page: Page) => page.getByRole('region', { name: 'Playback' });
const press = (page: Page, name: string) =>
  playback(page).getByRole('button', { name, exact: true }).click();
const timeline = (page: Page) => playback(page).getByRole('slider', { name: 'Time' });
const time = async (page: Page) => Number(await timeline(page).inputValue());
async function picture(page: Page) {
  await drawn(page);
  return page.locator('#viewport').screenshot();
}

const hint = (page: Page) => page.locator('.hint');
/** Opens Test and waits until the whole test has been worked out. */
async function runTest(page: Page): Promise<void> {
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  // On a phone, the controls of a selected member would cover the view.
  await page.keyboard.press('Escape');
  await pressButton(page, 'Test');
  await expect(playback(page)).toBeVisible();
  await wholeTest(page);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('asks for something to test when nothing is built', async ({ page }) => {
  await pressButton(page, 'Test');
  await expect(hint(page)).toHaveText(/Build something/);
  await expect(playback(page)).toBeHidden();
});

test('a car crosses a strong bridge, and nothing breaks', async ({ page }) => {
  await drawStrongBridge(page);
  await runTest(page);
  await expect(playback(page).locator('.marks i')).toHaveCount(0);
  const end = Number(await timeline(page).getAttribute('max'));
  // About 32 m at 5 m/s, and two seconds more.
  expect(end).toBeGreaterThan(8);
  expect(end).toBeLessThan(20);
  await timeline(page).fill('1');
  const before = await picture(page);
  await timeline(page).fill('5');
  expect((await picture(page)).equals(before)).toBe(false);
});

test('the timeline does not slip away while it is held', async ({ page }) => {
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await page.keyboard.press('Escape');
  await pressButton(page, 'Test');
  await expect(playback(page)).toBeVisible();
  const box = await timeline(page).boundingBox();
  if (!box) throw new Error('Not shown');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const length = await timeline(page).getAttribute('max');
  await expect.poll(() => testing(page), { timeout: 20_000 }).toBe(false);
  await drawn(page);
  expect(await timeline(page).getAttribute('max')).toBe(length);
  // Let go somewhere else.
  await page.mouse.move(box.x + box.width / 2, box.y - 100);
  await page.mouse.up();
  expect(Number(await wholeTest(page))).toBeGreaterThan(Number(length) + 1);
});

test('marks a joint once it gives way, where it goes', async ({ page, hasTouch }) => {
  // It rests on the left bank by less than a metre, and reaches over the gap.
  await draw(page, 0.17, 0.6, 0.5, 'steel');
  await thicken(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const [x, y] = [0.19 * width, 0.505 * height];
  await toggleTool(page, 'Joint');
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.getByRole('combobox', { name: 'Joint type' }).selectOption('glued');
  await runTest(page);
  await expect(playback(page).locator('.marks .joint')).toHaveCount(1);
  // The edge of the bank cracks under it as well.
  await expect(playback(page).locator('.marks i:not(.joint)')).not.toHaveCount(0);
  // Its weight takes a moment to come on.
  const controls = await playback(page).boundingBox();
  for (const [moment, said, marked] of [
    ['0.1', false, false],
    ['0.5', true, true],
    // By now it has slipped off the bank.
    ['3', true, false],
    ['0.1', false, false],
  ] as const) {
    await timeline(page).fill(moment);
    if (said) await expect(hint(page)).toHaveText(/purple has started to give way/);
    else await expect(hint(page)).toBeHidden();
    // The picture follows a frame later.
    await expect.poll(() => isPurpleAt(page, x, y)).toBe(marked);
    // The message must not move what the player is about to press.
    expect(await playback(page).boundingBox()).toEqual(controls);
  }
  // Nor on a phone held sideways.
  await page.setViewportSize({ width: 740, height: 360 });
  const sideways = await playback(page).boundingBox();
  await timeline(page).fill('0.5');
  await expect(hint(page)).toBeVisible();
  expect(await playback(page).boundingBox()).toEqual(sideways);
  await page.setViewportSize({ width, height });
  // Nothing of it is left in the other modes.
  await timeline(page).fill('0.5');
  await pressButton(page, 'Design');
  await expect(hint(page)).not.toHaveText(/purple/);
  await expect.poll(() => isPurpleAt(page, x, y)).toBe(false);
});

test('waits with the test until the shapes are known to be possible', async ({ page }) => {
  const engine = await holdEngine(page);
  await page.reload();
  await expect(page.getByText('Cost $0')).toBeVisible();
  await engine.hold();
  await drawStrongBridge(page);
  await pressButton(page, 'Test');
  await page.waitForTimeout(300);
  expect(testing(page)).toBe(false);
  await engine.release();
  await expect(playback(page)).toBeVisible();
});

const waiting = (page: Page) => page.getByRole('region', { name: 'Working out the test' });

test('a test that takes long to begin says how far it is, and can be stopped', async ({ page }) => {
  await slowTest(page);
  await page.reload();
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await pressButton(page, 'Test');
  await expect(waiting(page)).toContainText(/ [1-9]\d?%/);
  await expect(waiting(page).getByRole('progressbar', { name: 'Worked out' })).toBeVisible();
  await expect(playback(page)).toBeHidden();
  await waiting(page).getByRole('button', { name: /^Stop/ }).click();
  await expect(waiting(page)).toBeHidden();
  await expect.poll(() => testing(page)).toBe(false);
  const design = page.getByRole('button', { name: 'Design', exact: true });
  await expect(design).toHaveAttribute('aria-pressed', 'true');
  await expect(design).toBeFocused();
});

test('says how far a test is when playback has to wait for it, until all of it is there', async ({
  page,
}) => {
  const slow = await slowTest(page);
  await page.reload();
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await slow.letThrough(1);
  await pressButton(page, 'Test');
  await expect(playback(page)).toBeVisible();
  await expect(waiting(page)).toContainText(/ [1-9]\d?%/);
  await slow.letThrough(10_000);
  await expect(waiting(page)).toBeHidden({ timeout: 20_000 });
  await expect(playback(page)).toBeVisible();
});

test('leaving Test ends the simulation, and coming back runs it again', async ({ page }) => {
  await drawStrongBridge(page);
  await runTest(page);
  await pressButton(page, 'Design');
  await expect(playback(page)).toBeHidden();
  await pressButton(page, 'Test');
  await pressButton(page, 'Design');
  await expect.poll(() => testing(page)).toBe(false);
  await expect(playback(page)).toBeHidden();
  await pressButton(page, 'Test');
  await expect(playback(page)).toBeVisible();
});

test.describe('with a bridge too weak for its own weight', () => {
  /** Before and after it breaks, in seconds. */
  const [WHOLE, BROKEN] = ['0.05', '2'];

  test.beforeEach(async ({ page }) => {
    await drawBridge(page);
    await runTest(page);
  });

  test('plays by itself, then pauses, reverses and slows down', async ({ page }) => {
    await expect.poll(() => time(page)).toBeGreaterThan(0.2);
    await press(page, 'Pause');
    const paused = await time(page);
    await page.waitForTimeout(200);
    expect(await time(page)).toBe(paused);

    await timeline(page).fill('4');
    await playback(page).getByRole('combobox', { name: 'Speed' }).selectOption('1/10×');
    await press(page, 'Reverse');
    await expect.poll(() => time(page)).toBeLessThan(4);
    await press(page, 'Pause');
    // At full speed, a slow machine could have gone all the way back by now.
    expect(await time(page)).toBeGreaterThan(2);
  });

  test('can be pressed on the mark of a break', async ({ page }) => {
    await timeline(page).fill('3');
    const mark = await playback(page).locator('.marks i').first().boundingBox();
    if (!mark) throw new Error('No mark');
    await page.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
    // It gives way as soon as its weight comes on.
    expect(await time(page)).toBeLessThan(0.5);
  });

  test('fits on a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const panel = await playback(page).boundingBox();
    for (const part of [timeline(page), playback(page).getByText(/ s$/)]) {
      const box = await part.boundingBox();
      if (!panel || !box) throw new Error('Not shown');
      expect(box.x + box.width).toBeLessThan(panel.x + panel.width);
    }
  });

  test('shows the same moment again after going past the break and back', async ({ page }) => {
    await timeline(page).fill(WHOLE);
    const whole = await picture(page);
    await timeline(page).fill(BROKEN);
    expect((await picture(page)).equals(whole)).toBe(false);
    await timeline(page).fill(WHOLE);
    expect((await picture(page)).equals(whole)).toBe(true);
  });

  test('switches layers while paused', async ({ page }) => {
    await timeline(page).fill(WHOLE);
    const layers = page.getByRole('region', { name: 'Layers' });
    const before = await picture(page);
    await layers.getByRole('button', { name: 'Movement' }).click();
    await expect(layers).toContainText(/enlarged \d+×/, { useInnerText: true });
    expect((await picture(page)).equals(before)).toBe(false);
    await timeline(page).fill(BROKEN);
    await expect(layers).toContainText('real size', { useInnerText: true });
    expect(await time(page)).toBe(Number(BROKEN));
  });

  test('plays and pauses with the space bar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Phones have no space bar.');
    await expect(playback(page).getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(playback(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(playback(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  });
});
