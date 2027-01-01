import { expect, type Page, test } from '@playwright/test';
import {
  dragMouse,
  draw,
  drawn,
  drawStrongBridge,
  openPassing,
  press,
  results,
  showStress,
  slowTest,
  startBeforeHeavyLoad,
  toggleTool,
  wholeTest,
} from './drawing';

const PHONES = [
  [320, 460],
  [320, 568],
  [360, 560],
  [360, 640],
  [375, 553],
  [375, 667],
  [412, 839],
  [430, 740],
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
  '.manual-button',
  '.grid-picker',
  '#ui .skip',
  '.goals',
  '.cost-panel',
  '.layers',
  '.verdict',
  '.hint',
  '.playback',
  '.waiting',
  '.toolbar:not(.point-menu)',
  '.point-menu',
];

/** Pairs of panels that overlap, and panels that leave the screen. The dock scrolls and clips its own. */
const clashes = (page: Page) =>
  page.evaluate((selectors) => {
    const boxes = selectors.flatMap((name) =>
      [...document.querySelectorAll(name)]
        .filter((element) => getComputedStyle(element).visibility === 'visible')
        .map((element) => {
          const { left, right, ...box } = element.getBoundingClientRect().toJSON() as DOMRect;
          // What is placed elsewhere on the view is not cut off by it.
          const isInDock = getComputedStyle(element).position !== 'absolute';
          const dock = isInDock ? element.closest('.dock')?.getBoundingClientRect() : undefined;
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
      .filter((control) => getComputedStyle(control).visibility === 'visible')
      .filter((control) => control.getClientRects().length > 0)
      .filter((control) => {
        control.scrollIntoView({ block: 'nearest' });
        const { left, top, width, height } = control.getBoundingClientRect();
        const hit = document.elementFromPoint(left + width / 2, top + height / 2);
        return !hit || !control.contains(hit);
      })
      .map((control) => control.textContent || control.getAttribute('aria-label')),
  );

/** Controls in the bar that run past the sides of the screen, or whose names do not fit. */
const squeezed = (page: Page) =>
  page.locator('.tools :is(button, .pick, output)').evaluateAll((buttons) =>
    buttons
      .filter((b) => b.getClientRects().length > 0)
      .filter((b) => {
        const { left, right } = b.getBoundingClientRect();
        // A picker may shorten what is picked, but the picture stays whole. The list that lies over it
        // cannot be seen, and is wider than it in Safari.
        const picture = b.matches('.pick') && b.querySelector('.icon')?.getBoundingClientRect();
        const isCut = picture
          ? picture.left < left || picture.right > right
          : b.scrollWidth > b.clientWidth && getComputedStyle(b).display !== 'inline';
        return left < 0 || right > window.innerWidth || isCut;
      })
      .map((b) => b.textContent),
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
    // The menu at a point follows with the view. Waiting takes long without a graphics card.
    if (await page.locator('.point-menu').isVisible()) await drawn(page);
    const at = `${state}, ${width}×${height}`;
    // What goes below the header follows it a moment later.
    await expect.soft.poll(() => clashes(page), at).toEqual([]);
    expect.soft(await unreachable(page), at).toEqual([]);
    expect.soft(await cutOff(page), at).toEqual([]);
    expect.soft(await squeezed(page), at).toEqual([]);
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
  await press(page, 'Scenario');
  await expect(page.locator('.goals')).toBeVisible();
  // While it opens, it is cut off.
  await page
    .locator('.goals')
    .evaluate((list) => Promise.all(list.getAnimations().map((opening) => opening.finished)));
  await expectRoom(page, `${state} with goals`, true);
  await press(page, 'Scenario');
}

/** Tries every phone with what the cost is made up of. */
async function expectRoomWithCosts(page: Page, state: string): Promise<void> {
  const button = page.getByRole('button', { name: /^Cost / });
  const panel = page.locator('.cost-panel');
  await button.click();
  await expect(panel).toBeVisible();
  await expectRoom(page, `${state} with costs`, false);
  // More and longer lines than the bridge here has, as where each type of joint has its own price.
  await panel.locator('tbody').evaluate((rows) => {
    const lines = [
      ['Steel', '12.35 m³', '$1,000/m³', '$12,345'],
      ['Concrete', '105.35 m³', '$100/m³', '$10,535'],
      ['Timber', '12.35 m³', '$200/m³', '$2,470'],
      ['Cable', '12.35 m³', '$300/m³', '$3,705'],
      ['Merged joints', '12.35 m²', '$125/m²', '$1,544'],
      ['Bolted joints', '12.35 m²', '$375/m²', '$4,631'],
      ['Glued joints', '12.35 m²', '$125/m²', '$1,544'],
      ['Sliding joints', '12.35 m²', '$125/m²', '$1,544'],
    ];
    const [first] = rows.children;
    if (!first) throw new Error('No line to copy');
    const all = lines.map((texts) => {
      const row = first.cloneNode(true) as Element;
      texts.forEach((text, cell) => {
        const at = row.children[cell];
        if (at) at.textContent = text;
      });
      return row;
    });
    rows.replaceChildren(...all);
  });
  await expectRoom(page, `${state} with many costs`, false);
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    const [cut, room] = await panel.evaluate((p) => [
      p.scrollWidth - p.clientWidth,
      p.clientHeight,
    ]);
    const at = `${state} with costs, ${width}×${height}`;
    expect.soft(cut, at).toBeLessThanOrEqual(0);
    expect.soft(room, at).toBeGreaterThan(60);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await button.click();
}

/** Presses the bridge at a place across the view, given as a fraction. */
async function pressBridge(page: Page, x: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(x * width, 0.5 * height);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  // The cost already shows while a member is dragged, and the design is only kept once it is let go.
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('bridge-horizons.design.1.first-crossing') ?? ''),
    )
    .toContain('stations');
});

test('nothing covers anything else in Build with a member selected, at any phone size', async ({
  page,
}) => {
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectRoomWithGoals(page, 'Build');
  await expectRoomWithCosts(page, 'Build');
});

test('the thickness can change while the cost is open on an upright phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const cost = page.locator('.cost-panel tbody tr').first().locator('td').last();
  await page.getByRole('button', { name: /^Cost / }).click();
  const before = (await cost.textContent()) ?? '';
  await press(page, 'Higher');
  await expect(cost).not.toHaveText(before);
});

test('the menu at a point covers nothing else, and not the point, at any phone size', async ({
  page,
}) => {
  const menu = page.getByRole('group', { name: 'Point' });
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await showStress(page);
  await pressBridge(page, 0.3);
  // This gives it a point in the middle.
  await page.getByRole('combobox', { name: 'Height profile' }).selectOption('arched');
  await expect(page.getByText('Height 0.15 to 0.3 m')).toBeVisible();
  await page.mouse.click(0.5 * width, 0.5 * height);
  await expect(menu).toBeVisible();
  await expectRoom(page, 'A selected point with stress', false);
  await press(page, 'Stress');
  await expectRoomWithGoals(page, 'A selected point');
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    await drawn(page);
    const box = await menu.boundingBox();
    if (!box) throw new Error('Not on screen');
    // The point is halfway up the view, and about 8 px large.
    const distance = Math.max(height / 2 - box.y - box.height, box.y - height / 2);
    expect.soft(distance, `${width}×${height}`).toBeGreaterThan(height < 330 ? 15 : 22);
  }
});

test('nothing covers anything else with a tool, at any phone size', async ({ page }) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await toggleTool(page, 'Joint');
  await page.mouse.click(0.15 * width, 0.505 * height);
  await page.getByRole('combobox', { name: 'Joint type' }).selectOption('slide');
  await expect(page.getByRole('button', { name: 'Keep the other' })).toBeVisible();
  await expectRoomWithGoals(page, 'Joint with one selected');
  for (const tool of ['Shape', 'Build', 'Trim', 'Select', 'Loads'] as const) {
    await toggleTool(page, tool);
    await expectRoom(page, tool, false);
  }
  await toggleTool(page, 'Select');
  await pressBridge(page, 0.5);
  await expect(page.getByRole('button', { name: 'Delete selected' })).toBeVisible();
  await expectRoomWithGoals(page, 'Select with one selected');
});

test('nothing covers anything else with a new shape or member, at any phone size', async ({
  page,
}) => {
  // Results stay on with every tool.
  await showStress(page);
  await toggleTool(page, 'Shape');
  await page.getByRole('combobox', { name: 'Shape' }).selectOption('hexagon');
  await expectRoom(page, 'Shape with a hexagon', false);
  await dragMouse(page, [0.4, 0.3], [0.6, 0.3]);
  await expect(page.locator('output', { hasText: /^Width / })).toBeVisible();
  await expectRoomWithGoals(page, 'A selected hexagon');
  await press(page, 'Delete member');
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.2, 0.3], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectRoomWithGoals(page, 'Build with a new member');
});

test('nothing covers anything else with a new pattern, at any phone size', async ({ page }) => {
  await toggleTool(page, 'Pattern');
  await expectRoom(page, 'Pattern', false);
  await dragMouse(page, [0.2, 0.2], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Thicker' })).toBeVisible();
  await expectRoomWithGoals(page, 'A new pattern');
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
      const dock = await page.locator('.dock').boundingBox();
      // The points are halfway up the view, and a fingertip reaches 22 px.
      const at = `${state}, ${width}×${height}`;
      expect.soft(dock?.y, at).toBeGreaterThan(height / 2 + 22);
    }
  };
  await expectInView('selected');
  await toggleTool(page, 'Build');
  await expectInView('building');
  await dragMouse(page, [0.2, 0.3], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectInView('drawn');
});

test('the controls leave a level bridge in view on phones held sideways', async ({ page }) => {
  // With the bars of the browser, an iPhone leaves about 330 px. A new page starts with a level bridge.
  const expectInView = async (state: string) => {
    for (const [width, height] of [
      [667, 331],
      [667, 375],
      [740, 360],
      [844, 390],
      [852, 331],
    ] as const) {
      await page.setViewportSize({ width, height });
      const at = `${state}, ${width}×${height}`;
      const dock = await page.locator('.dock').boundingBox();
      // A fingertip reaches 22 px.
      expect.soft(dock?.y, at).toBeGreaterThan(height / 2 + 22);
      const hint = page.locator('.hint');
      if (await hint.isVisible()) {
        const box = await hint.boundingBox();
        expect.soft((box?.y ?? 0) + (box?.height ?? 0), at).toBeLessThan(height / 2 - 22);
      }
      // All of the rows show without scrolling.
      const cut = await page.locator('.dock').evaluate((d) => d.scrollHeight - d.clientHeight);
      expect.soft(cut, at).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  };
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectInView('selected');
  await toggleTool(page, 'Build');
  await expectInView('building');
  await dragMouse(page, [0.2, 0.3], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectInView('drawn');
  await toggleTool(page, 'Pattern');
  await dragMouse(page, [0.2, 0.2], [0.8, 0.3]);
  await expect(page.getByRole('button', { name: 'Thicker' })).toBeVisible();
  await expectInView('pattern');
});

test('controls keep clear of the notch and the home bar', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Setting the safe area needs the Chromium protocol.');
  const browser = await page.context().newCDPSession(page);
  const insets = { top: 0, bottom: 21, left: 59, right: 59 };
  await browser.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.setViewportSize({ width: 852, height: 331 });
  for (const tool of ['none', 'Build', 'Pattern'] as const) {
    if (tool !== 'none') await toggleTool(page, tool);
    const boxes = await page
      .locator('#ui > header > *, .dock > :not([hidden])')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    for (const { left, right, bottom } of boxes.filter(({ width }) => width > 0)) {
      expect.soft(left, tool).toBeGreaterThanOrEqual(insets.left);
      expect.soft(right, tool).toBeLessThanOrEqual(852 - insets.right);
      expect.soft(bottom, tool).toBeLessThanOrEqual(331 - insets.bottom);
    }
    const dock = await page.locator('.dock').evaluate((d) => d.scrollHeight - d.clientHeight);
    expect.soft(dock, tool).toBeLessThanOrEqual(0);
  }
});

test('Undo stays under the finger, whatever else is in the bar', async ({ page }) => {
  const undo = page.getByRole('button', { name: 'Undo' });
  const states: (() => Promise<void>)[] = [
    () => press(page, 'Done'),
    () => press(page, 'Build'),
    () => dragMouse(page, [0.3, 0.3], [0.7, 0.3]),
    () => toggleTool(page, 'Joint'),
    () => toggleTool(page, 'Pattern'),
    () => dragMouse(page, [0.3, 0.2], [0.7, 0.3]),
  ];
  const SIZES = [
    [320, 568],
    [390, 664],
    [430, 740],
    [500, 740],
    [600, 800],
    [568, 320],
    [667, 331],
    [852, 331],
    [1280, 720],
  ] as const;
  const places = async () => {
    const all: { x: number; y: number }[] = [];
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const box = await undo.boundingBox();
      if (!box) throw new Error('Not on screen');
      all.push({ x: Math.round(box.x), y: Math.round(box.y) });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    return all;
  };
  const before = await places();
  for (const [i, next] of states.entries()) {
    await next();
    for (const [j, { x, y }] of (await places()).entries()) {
      const at = `State ${i}, ${SIZES[j]?.join('×')}`;
      expect.soft(Math.abs(x - (before[j]?.x ?? 0)), at).toBeLessThanOrEqual(2);
      expect.soft(Math.abs(y - (before[j]?.y ?? 0)), at).toBeLessThanOrEqual(2);
    }
  }
});

test('the controls for a member take one row on low phones, and stay with a point selected', async ({
  page,
}) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.07 * width, 0.5 * height);
  await expect(page.getByRole('group', { name: 'Point' })).toBeVisible();
  for (const [width, height] of [
    [667, 331],
    [844, 390],
    [390, 664],
  ] as const) {
    await page.setViewportSize({ width, height });
    await press(page, 'Fit');
    await expect(page.getByRole('group', { name: 'Point' })).toBeVisible();
    for (const name of ['Done', 'Arch', 'Road', 'Delete member'])
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    const row = await page.locator('.tools').boundingBox();
    expect.soft(row?.height, `${width}×${height}`).toBeLessThan(width < height ? 125 : 70);
  }
});

test('the controls for a member are wide enough to press on phones', async ({ page }) => {
  // Fewer in a row upright, where they take two.
  for (const [width, height, least] of [
    [667, 331, 30],
    [812, 325, 30],
    [390, 664, 30],
    [360, 640, 30],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
    for (const button of await page.locator('.tools button:visible').all()) {
      const box = await button.boundingBox();
      expect.soft(box?.width, `${width}`).toBeGreaterThanOrEqual(least);
      expect.soft(box?.height, `${width}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('the controls for a load leave the sagging bridge in view on upright phones', async ({
  page,
}) => {
  await toggleTool(page, 'Loads');
  await pressBridge(page, 0.5);
  await expect(page.getByRole('button', { name: 'Remove load' })).toBeVisible();
  // This has a longer hint.
  await pressBridge(page, 0.99);
  await expect(page.locator('.hint')).toHaveText(/Nothing under a load/);
  for (const wide of [false, true]) {
    // Some phones have wider letters.
    if (wide) await page.addStyleTag({ content: '#ui { letter-spacing: 0.05em }' });
    for (const [width, height] of [
      [320, 568],
      [360, 560],
      [375, 553],
      [393, 659],
      [412, 721],
      [412, 799],
    ] as const) {
      await page.setViewportSize({ width, height });
      const hint = await page.locator('.hint').boundingBox();
      // Movement is drawn at most a quarter as large as the bridge, which is as wide as the view.
      const lowest = height / 2 + width / 4;
      const at = `${width}×${height}${wide ? ' with wide letters' : ''}`;
      expect.soft(hint?.y, at).toBeGreaterThan(lowest);
      expect.soft(await clashes(page), at).toEqual([]);
    }
  }
});

test('nothing covers anything else when there is no stress to show, at any phone size', async ({
  page,
}) => {
  await draw(page, 0.3, 0.7, 0.35);
  await showStress(page);
  await expect(page.locator('.hint')).toHaveText(/Cannot check/);
  await expectRoomWithGoals(page, 'No stress');
  await press(page, 'Stress');
  await expect(page.locator('.hint')).not.toHaveText(/Cannot check/);
});

test('nothing covers anything else with stress and a member selected, at any phone size', async ({
  page,
}) => {
  // It tries every phone seven times.
  test.slow();
  await showStress(page);
  await expect(results(page)).toBeVisible();
  await pressBridge(page, 0.3);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expectRoomWithGoals(page, 'Stress');
  await press(page, 'Movement');
  await expect(page.getByText(/^Movement enlarged \d+×$/)).toBeVisible();
  await press(page, 'Forces');
  await expectRoomWithGoals(page, 'Stress with every layer');
  await expectRoomWithCosts(page, 'Stress with every layer');
  await press(page, 'Strain');
  await expectRoom(page, 'Strain', false);
  await toggleTool(page, 'Loads');
  await page.mouse.click(640, 360);
  await expect(page.getByRole('button', { name: 'Remove load' })).toBeVisible();
  await expectRoomWithGoals(page, 'Loads');
});

test('a low screen tells how much movement is enlarged in its button', async ({ page }) => {
  await showStress(page);
  await press(page, 'Movement');
  await expect(page.getByText(/^Movement enlarged \d+×$/)).toBeVisible();
  await page.setViewportSize({ width: 667, height: 375 });
  await expect(page.getByText(/^Movement enlarged/)).toBeHidden();
  await expect(page.getByRole('button', { name: /^Movement \d+×$/ })).toBeVisible();
});

test('nothing covers anything else after a test, at any phone size', async ({ page }) => {
  // So that the verdict has the button to the next level.
  await startBeforeHeavyLoad(page);
  await openPassing(page);
  await press(page, 'Test');
  const timeline = page.getByRole('slider', { name: 'Time' });
  await expect(timeline).toBeVisible();
  const end = await wholeTest(page);
  await timeline.fill(end);
  await expect(page.locator('.verdict').getByRole('link')).toBeVisible();
  // It opened by itself.
  await expect(page.locator('.goals')).toBeVisible();
  await press(page, 'Scenario');
  await expectRoomWithGoals(page, 'Test');
  for (const layer of ['Stress', 'Movement', 'Forces']) await press(page, layer);
  await expectRoomWithGoals(page, 'Test with every layer');
  await expectRoomWithCosts(page, 'Test with every layer');
});

test('nothing covers anything else in a lesson, with the way past it, at any phone size', async ({
  page,
}) => {
  // This one has layers too.
  for (const lesson of ['weak-link', 'hang-it']) {
    await page.goto(`./?scenario=${lesson}`);
    await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Skip tutorial' })).toBeVisible();
    await expectRoomWithGoals(page, lesson);
  }
});

test('nothing covers anything else while a slow test is worked out, at any phone size', async ({
  page,
}) => {
  const slow = await slowTest(page);
  await page.reload();
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await slow.letThrough(1);
  await press(page, 'Test');
  await expect(page.getByRole('region', { name: 'Playback' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Working out the test' })).toBeVisible();
  await expectRoomWithGoals(page, 'A slow test');
});

test('the tools are large enough to press on phones', async ({ page }) => {
  await press(page, 'Done');
  // What fits: fingers want 44 px, but there are ten in a row.
  for (const [width, least] of [
    [320, 27],
    [360, 28],
    [390, 33],
    [412, 35],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    const buttons = await page.locator('.tools button:visible').all();
    expect(buttons).toHaveLength(10);
    for (const button of buttons) {
      const box = await button.boundingBox();
      expect.soft(box?.width, `${width}`).toBeGreaterThanOrEqual(least);
      expect.soft(box?.height, `${width}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('high contrast shows which mode is active', async ({ page }) => {
  await press(page, 'Done');
  await page.emulateMedia({ forcedColors: 'active' });
  const colour = (name: string) =>
    page
      .getByRole('button', { name, exact: true })
      .evaluate((element) => getComputedStyle(element).backgroundColor);
  const highlight = await page.evaluate(() => {
    const sample = document.createElement('div');
    sample.style.cssText = 'forced-color-adjust: none; background: Highlight';
    document.body.append(sample);
    return getComputedStyle(sample).backgroundColor;
  });
  await expect.poll(() => colour('Design')).toBe(highlight);
  expect(await colour('Joint')).not.toBe(highlight);
});
