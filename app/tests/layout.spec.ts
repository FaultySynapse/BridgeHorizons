import { expect, type Page, test } from '@playwright/test';
import { dragMouse, drawStrongBridge, press } from './drawing';

const PHONES = [
  [320, 460],
  [320, 568],
  [360, 560],
  [360, 640],
  [375, 553],
  [375, 667],
  [412, 839],
  [568, 320],
  [600, 440],
  [640, 360],
  [667, 375],
  [740, 360],
  [844, 390],
] as const;

/** Everything that lies over the view, and must not lie over each other. */
const PANELS = [
  '.modes',
  '.hud',
  '.goals-button',
  '.goals',
  '.layers',
  '.verdict',
  '.hint',
  '.playback',
  '.toolbar',
];

/** Pairs of panels that overlap, and panels that leave the screen. The dock scrolls and clips its own. */
const clashes = (page: Page) =>
  page.evaluate((selectors) => {
    const boxes = selectors.flatMap((name) =>
      [...document.querySelectorAll(name)]
        .map((element) => {
          const { left, right, ...box } = element.getBoundingClientRect().toJSON() as DOMRect;
          const dock = element.closest('.dock')?.getBoundingClientRect();
          const top = Math.max(box.top, dock?.top ?? Number.NEGATIVE_INFINITY);
          const bottom = Math.min(box.bottom, dock?.bottom ?? Number.POSITIVE_INFINITY);
          return { name, box: { left, right, top, bottom } };
        })
        .filter(({ box }) => box.right > box.left && box.bottom > box.top),
    );
    return boxes.flatMap(({ name, box }, i) => [
      ...(box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight
        ? [`${name} leaves the screen`]
        : []),
      ...boxes
        .slice(i + 1)
        .filter(
          ({ box: other }) =>
            Math.min(box.right, other.right) - Math.max(box.left, other.left) > 0.5 &&
            Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 0.5,
        )
        .map((other) => `${name} and ${other.name}`),
    ]);
  }, PANELS);

/** Controls that cannot be pressed, even after scrolling to them. */
const unreachable = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#ui button, #ui select, #ui input')]
      .filter((control) => control.getClientRects().length > 0)
      .filter((control) => {
        control.scrollIntoView({ block: 'nearest' });
        const { left, top, width, height } = control.getBoundingClientRect();
        const hit = document.elementFromPoint(left + width / 2, top + height / 2);
        return !hit || !control.contains(hit);
      })
      .map((control) => control.textContent || control.getAttribute('aria-label')),
  );

/** Layer switches whose names do not fit. */
const cutOff = (page: Page) =>
  page
    .locator('.switches button')
    .evaluateAll((buttons) =>
      buttons.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent),
    );

async function expectRoom(page: Page, state: string, goals: boolean): Promise<void> {
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    const at = `${state}, ${width}×${height}`;
    expect.soft(await clashes(page), at).toEqual([]);
    expect.soft(await unreachable(page), at).toEqual([]);
    expect.soft(await cutOff(page), at).toEqual([]);
    if (!goals) continue;
    // It scrolls where it does not fit, but at least the goal itself shows.
    const list = await page.locator('.goals').boundingBox();
    expect.soft(list?.height, at).toBeGreaterThan(60);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

/** Tries every phone with the goals closed, then open, then closes them again. */
async function expectRoomWithGoals(page: Page, state: string): Promise<void> {
  await expectRoom(page, state, false);
  await press(page, 'Goals');
  await expect(page.locator('.goals')).toBeVisible();
  await expectRoom(page, `${state} with goals`, true);
  await press(page, 'Goals');
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
});

test('nothing covers anything else in Build with a member selected, at any phone size', async ({
  page,
}) => {
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectRoomWithGoals(page, 'Build');
});

test('nothing covers anything else with a tool, at any phone size', async ({ page }) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await press(page, 'Joint');
  await page.mouse.click(0.15 * width, 0.505 * height);
  await page.getByRole('combobox', { name: 'Joint type' }).selectOption('slide');
  await expect(page.getByRole('button', { name: 'Keep the other' })).toBeVisible();
  await expectRoomWithGoals(page, 'Joint with one selected');
  for (const tool of ['Shape', 'Build']) {
    await press(page, tool);
    await expectRoom(page, tool, false);
  }
  await dragMouse(page, [0.2, 0.3], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectRoomWithGoals(page, 'Build with a new member');
});

test('the controls for a level bridge leave its points in view on upright phones', async ({
  page,
}) => {
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  const expectInView = async (state: string) => {
    for (const [width, height] of [
      [320, 568],
      [360, 560],
      [375, 553],
      [393, 692],
      [412, 799],
      [412, 801],
    ] as const) {
      await page.setViewportSize({ width, height });
      const hint = await page.locator('.hint').boundingBox();
      // The points are halfway up the view, and a fingertip reaches 22 px.
      const at = `${state}, ${width}×${height}`;
      expect.soft(hint?.y, at).toBeGreaterThan(height / 2 + 22);
    }
  };
  await expectInView('selected');
  await press(page, 'Build');
  await expectInView('building');
  await dragMouse(page, [0.2, 0.3], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectInView('drawn');
});

test('the row of controls that scrolls shows the one in focus, and starts at the front', async ({
  page,
}) => {
  const row = page.locator('.member');
  for (const width of [320, 375, 412]) {
    await page.setViewportSize({ width, height: 667 });
    await row.getByRole('button', { name: 'Lower' }).focus();
    for (const name of ['Higher', 'Road', 'Height profile', 'Delete member']) {
      await page.keyboard.press('Tab');
      const control = row.getByLabel(name).or(row.getByRole('button', { name, exact: true }));
      await expect(control).toBeFocused();
      const box = await control.boundingBox();
      const around = await row.boundingBox();
      if (!box || !around) throw new Error('Not on screen');
      expect.soft(box.x, `${name} at ${width}`).toBeGreaterThanOrEqual(around.x);
      // The last 32 px fade out.
      const end = around.x + around.width - 32;
      expect.soft(box.x + box.width, `${name} at ${width}`).toBeLessThanOrEqual(end + 0.5);
    }
  }
  expect(await row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await press(page, 'Undo');
  await expect(row).toBeHidden();
  await press(page, 'Redo');
  await expect(row).toBeVisible();
  expect(await row.evaluate((element) => element.scrollLeft)).toBe(0);
});

test('nothing covers anything else in Check with a member selected, at any phone size', async ({
  page,
}) => {
  // It tries every phone seven times.
  test.slow();
  await press(page, 'Check');
  await expect(page.locator('.layers')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectRoomWithGoals(page, 'Check');
  await press(page, 'Movement');
  await expect(page.getByText(/^Movement enlarged \d+×$/)).toBeVisible();
  await press(page, 'Forces');
  await expectRoomWithGoals(page, 'Check with every layer');
  await press(page, 'Strain');
  await expectRoom(page, 'Check with strain', false);
  await press(page, 'Add load');
  await page.mouse.click(640, 360);
  await expect(page.getByRole('button', { name: 'Remove load' })).toBeVisible();
  await expectRoomWithGoals(page, 'Check with a load');
});

test('a low screen tells how much movement is enlarged in its button', async ({ page }) => {
  await press(page, 'Check');
  await press(page, 'Movement');
  await expect(page.getByText(/^Movement enlarged \d+×$/)).toBeVisible();
  await page.setViewportSize({ width: 667, height: 375 });
  await expect(page.getByText(/^Movement enlarged/)).toBeHidden();
  await expect(page.getByRole('button', { name: /^Movement \d+×$/ })).toBeVisible();
});

test('nothing covers anything else after a test, at any phone size', async ({ page }) => {
  await press(page, 'Test');
  const timeline = page.getByRole('slider', { name: 'Time' });
  await expect(timeline).toBeVisible();
  const testing = () => page.workers().some((w) => w.url().includes('test-worker'));
  await expect.poll(testing, { timeout: 20_000 }).toBe(false);
  await timeline.fill((await timeline.getAttribute('max')) ?? '');
  await expect(page.locator('.verdict')).toBeVisible();
  await expectRoomWithGoals(page, 'Test');
  await press(page, 'Movement');
  await press(page, 'Forces');
  await expectRoomWithGoals(page, 'Test with every layer');
});
