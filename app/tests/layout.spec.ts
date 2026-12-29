import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press } from './drawing';

const PHONES = [
  [320, 568],
  [360, 640],
  [375, 667],
  [412, 839],
  [568, 320],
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

/** Pairs of panels that overlap, and panels that leave the screen. */
const clashes = (page: Page) =>
  page.evaluate((selectors) => {
    const boxes = selectors.flatMap((name) =>
      [...document.querySelectorAll(name)]
        .map((element) => ({ name, box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0),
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

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
});

test('nothing covers anything else in Check with a member selected, at any phone size', async ({
  page,
}) => {
  await press(page, 'Check');
  await expect(page.locator('.layers')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeAttached();
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    expect(await clashes(page), `${width}×${height}`).toEqual([]);
  }
});

test('nothing covers anything else after a test with the goals open, at any phone size', async ({
  page,
}) => {
  await press(page, 'Test');
  const timeline = page.getByRole('slider', { name: 'Time' });
  await expect(timeline).toBeVisible();
  const testing = () => page.workers().some((w) => w.url().includes('test-worker'));
  await expect.poll(testing, { timeout: 20_000 }).toBe(false);
  await timeline.fill((await timeline.getAttribute('max')) ?? '');
  await expect(page.locator('.verdict')).toBeVisible();
  for (const open of [false, true]) {
    if (open) await press(page, 'Goals');
    for (const [width, height] of PHONES) {
      await page.setViewportSize({ width, height });
      const size = `${width}×${height}, ${open ? 'open' : 'closed'}`;
      expect(await clashes(page), size).toEqual([]);
      if (!open) continue;
      // It scrolls where it does not fit, but at least the goal itself shows.
      const list = await page.locator('.goals').boundingBox();
      expect(list?.height, size).toBeGreaterThan(60);
    }
  }
});
