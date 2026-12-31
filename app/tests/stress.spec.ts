import { expect, type Page, test } from '@playwright/test';
import {
  dragMouse,
  draw,
  drawBridge,
  press,
  results,
  screenshot,
  showStress,
  startDrag,
  thicken,
  toggleTool,
} from './drawing';

const layers = (page: Page) => page.getByRole('region', { name: 'Layers' });
const layer = (page: Page, name: string) => layers(page).getByRole('button', { name });

interface Seen {
  red: boolean;
  /** Dark enough to be an overload stripe. */
  stripes: boolean;
}

/** Which strong colours the beam has, and how far down the picture the lowest red is. */
async function look(page: Page): Promise<{ seen: Seen; lowestRed: number }> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // The beam between the banks. The panels and buttons stay outside it.
  const clip = { x: width * 0.2, y: height * 0.42, width: width * 0.6, height: height * 0.22 };
  const png = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    let red = 0;
    let dark = 0;
    let lowestRed = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r = 0, g = 0, b = 0] = pixels.subarray(i, i + 3);
      if (r - b > 100) {
        red++;
        lowestRed = Math.floor(i / 4 / image.width) / image.height;
      }
      if (r + g + b < 150) dark++;
    }
    return { seen: { red: red > 20, stripes: dark > 20 }, lowestRed };
  }, png);
}

const seen = async (page: Page) => (await look(page)).seen;

/** The colour at a place in the view, given as fractions of it: red, green and blue. */
async function colourAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: Math.round(x * width), y: Math.round(y * height), width: 2, height: 2 };
  const png = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  }, png);
}

/**
 * Whether anything near a place glows red. Looks a little above and below it, because members snap
 * to the grid and are only a few pixels high on a phone.
 */
async function glows(page: Page, x: number, y: number): Promise<boolean> {
  const { height } = page.viewportSize() ?? { height: 0 };
  for (let offset = -12; offset <= 12; offset += 4) {
    const [r, , b] = await colourAt(page, x, y + offset / height);
    if (r - b > 40) return true;
  }
  return false;
}

/** A place on the beam, clear of its points and dots. */
function beam(page: Page): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return [0.3 * width, 0.5 * height];
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('shows the ground on both sides from the start', async ({ page }) => {
  // The sky and grid are bluest. The ground is greener.
  for (const x of [0.12, 0.88]) {
    await expect
      .poll(async () => {
        const [, g, b] = await colourAt(page, x, 0.53);
        return g > b;
      })
      .toBe(true);
  }
});

test('has no results when nothing is built', async ({ page }) => {
  await showStress(page);
  await expect(results(page)).toBeHidden();
});

test('shows no simulation while building', async ({ page }) => {
  await drawBridge(page);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect(results(page)).toBeHidden();
  // Not even the solver is loaded.
  expect(page.workers().filter((worker) => worker.url().includes('analysis'))).toHaveLength(0);
});

test('shows stress under own weight until it is switched off', async ({ page }) => {
  await drawBridge(page);
  // On a phone, the controls of a selected member would cover the beam.
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(layers(page)).toContainText('Compression');
  // Concrete is far stronger in compression, so its blue stays too pale to look for.
  await expect.poll(() => seen(page)).toEqual({ red: true, stripes: true });

  await layer(page, 'Stress').click();
  await expect(layers(page)).not.toContainText('Compression', { useInnerText: true });
  await expect.poll(() => seen(page)).toEqual({ red: false, stripes: false });
  await expect(results(page)).toBeHidden();
});

test('one colour gives way to the other, and what is on goes off with another press', async ({
  page,
}) => {
  const pressed = async () => {
    const states: string[] = [];
    for (const name of ['Stress', 'Strain', 'Movement', 'Forces']) {
      const isOn = (await layer(page, name).getAttribute('aria-pressed')) === 'true';
      if (isOn) states.push(name);
    }
    return states;
  };
  // Also before anything is built.
  expect(await pressed()).toEqual([]);
  for (const [name, on] of [
    ['Stress', ['Stress']],
    ['Movement', ['Stress', 'Movement']],
    ['Strain', ['Strain', 'Movement']],
    ['Strain', ['Movement']],
    ['Forces', ['Movement', 'Forces']],
    ['Movement', ['Forces']],
  ] as const) {
    await layer(page, name).click();
    expect(await pressed()).toEqual(on);
  }
});

/** How far apart two pictures are on average, in steps of colour up to 255. */
const difference = (page: Page, a: string, b: string) =>
  page.evaluate(
    async (pictures) => {
      const [one, other] = await Promise.all(
        pictures.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('No 2D context');
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      if (!one || !other) throw new Error('No pictures');
      return one.reduce((sum, value, i) => sum + Math.abs(value - (other[i] ?? 0)), 0) / one.length;
    },
    [a, b],
  );

test('colours come and go gently', async ({ page }) => {
  // Holds each change at its beginning.
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...how) {
      const animation = animate.apply(this, how);
      animation.pause();
      return animation;
    };
  });
  await page.reload();
  await drawBridge(page);
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await page.waitForTimeout(300);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: 0.2 * width, y: 0.42 * height, width: 0.6 * width, height: 0.2 * height };
  const cover = page.locator('.dissolve');
  const picture = async () => (await screenshot(page, { clip })).toString('base64');
  for (const name of ['Stress', 'Strain', 'Strain']) {
    const before = await picture();
    await layer(page, name).click();
    await expect(cover).toBeVisible();
    expect(await difference(page, before, await picture())).toBeLessThan(1);
    await cover.evaluate((element) => {
      for (const animation of element.getAnimations()) animation.finish();
    });
    await expect(cover).toBeHidden();
    expect(await difference(page, before, await picture())).toBeGreaterThan(1);
  }
});

test('the surroundings stay as they are from a test to the design, and nothing covers a drag', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  // Counts how often one look begins to turn into another.
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...how) {
      if (this.className === 'dissolve') {
        document.body.dataset.fades = String(Number(document.body.dataset.fades ?? 0) + 1);
      }
      return animate.apply(this, how);
    };
  });
  await page.reload();
  const fades = async () => Number((await page.locator('body').getAttribute('data-fades')) ?? 0);
  await drawBridge(page, 'steel');
  await press(page, 'Test');
  await expect(page.getByRole('slider', { name: 'Time' })).toBeVisible();
  // The modes themselves fade as well.
  await page.waitForTimeout(500);
  const before = await fades();
  // For the first time, so that Design has yet to work out its own results.
  await layer(page, 'Stress').click();
  await expect.poll(fades).toBe(before + 1);
  await press(page, 'Design');
  await expect(results(page)).toBeVisible();
  await page.waitForTimeout(500);
  // One for the mode, and one as the colours of the bridge come back.
  expect(await fades()).toBe(before + 3);
  await page.mouse.click(...beam(page));
  const drag = await startDrag(page, hasTouch, 0.915, 0.5);
  await drag.to(0.7, 0.5);
  await expect(results(page)).toBeHidden();
  await screenshot(page);
  expect(await fades()).toBe(before + 3);
  await drag.lift();
});

test('does not tint the stress inside a joint', async ({ page }) => {
  await drawBridge(page);
  await thicken(page);
  await page.keyboard.press('Escape');
  const { height } = page.viewportSize() ?? { height: 0 };
  // The lower half of the beam is in the ground here. There is hardly any stress, which is pale.
  const brightness = async () => Math.min(...(await colourAt(page, 0.1, 0.5 + 3 / height)));
  await showStress(page);
  await expect(results(page)).toBeVisible();
  await expect.poll(brightness).toBeGreaterThan(220);
  await layer(page, 'Stress').click();
  await expect.poll(brightness).toBeLessThan(200);
});

test('shows movement and says how much it is enlarged', async ({ page }) => {
  await drawBridge(page);
  await thicken(page);
  // On a phone, the controls of a selected member would cover the beam.
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(results(page)).toBeVisible();
  await expect(layers(page)).not.toContainText('enlarged', { useInnerText: true });
  await expect.poll(async () => (await seen(page)).red).toBe(true);
  const before = (await look(page)).lowestRed;
  await layer(page, 'Movement').click();
  await expect(layers(page)).toContainText(/enlarged \d+×/, { useInnerText: true });
  // The middle of the beam sags.
  await expect.poll(async () => (await look(page)).lowestRed).toBeGreaterThan(before + 0.05);
});

test('bends gently when movement is switched on, and at once for those who prefer that', async ({
  page,
}) => {
  await drawBridge(page);
  await showStress(page);
  await expect.poll(async () => (await seen(page)).red).toBe(true);
  // How many frames are asked for during the switch. A single one means that it jumped.
  const frames = () =>
    page.evaluate(async () => {
      const ask = window.requestAnimationFrame;
      let count = 0;
      window.requestAnimationFrame = (callback) => {
        count++;
        return ask.call(window, callback);
      };
      const buttons = [...document.querySelectorAll<HTMLElement>('.switches button')];
      buttons.find((button) => button.textContent?.startsWith('Movement'))?.click();
      await new Promise((done) => setTimeout(done, 1000));
      window.requestAnimationFrame = ask;
      return count;
    });
  expect(await frames()).toBeGreaterThan(3);
  expect(await frames()).toBeGreaterThan(3);
  // Also with nothing else on, though results are not needed once it is straight.
  await layer(page, 'Stress').click();
  await expect(results(page)).toBeHidden();
  expect(await frames()).toBeGreaterThan(3);
  await expect(results(page)).toBeVisible();
  expect(await frames()).toBeGreaterThan(3);
  await expect(results(page)).toBeHidden();
  await layer(page, 'Stress').click();
  await expect(results(page)).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const isStill = () =>
    page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  await expect.poll(isStill).toBe(true);
  expect(await frames()).toBeLessThanOrEqual(2);
});

test('a ghost shows where to build while the bridge is bent, but not without a tool or with loads', async ({
  page,
}) => {
  const { height } = page.viewportSize() ?? { height: 0 };
  await drawBridge(page);
  await showStress(page);
  await layer(page, 'Movement').click();
  await page.waitForTimeout(800);
  // The front of the beam as built, near its top, which it has left there.
  const front = () => colourAt(page, 0.45, 0.5 - 4 / height);
  const bent = await front();
  const change = async () => {
    const now = await front();
    return Math.max(...now.map((value, i) => Math.abs(value - (bent[i] ?? 0))));
  };
  for (const [tool, ghost] of [
    ['Build', true],
    ['Loads', false],
    ['Joint', true],
    ['Joint', false],
  ] as const) {
    await toggleTool(page, tool);
    if (ghost) await expect.poll(change).toBeGreaterThan(15);
    else await expect.poll(change).toBeLessThan(5);
  }
  await layer(page, 'Movement').click();
  await toggleTool(page, 'Build');
  // As built, there is nothing to tell apart.
  await page.waitForTimeout(800);
  const flat = await front();
  await toggleTool(page, 'Build');
  await page.waitForTimeout(300);
  expect(await front()).toEqual(flat);
});

test('follows edits, and says when a member is loose', async ({ page }) => {
  await drawBridge(page);
  await showStress(page);
  await expect(results(page)).toBeVisible();
  // Clear of the beam, and of the panel on a phone.
  await draw(page, 0.3, 0.7, 0.35);
  await expect(page.locator('.hint')).toHaveText(/nothing stops member 2 from falling/);
  await expect(results(page)).toBeHidden();
  await expect.poll(() => glows(page, 0.52, 0.35)).toBe(true);
  await expect.poll(() => glows(page, 0.52, 0.5)).toBe(false);
  // Nothing to explain, so there is more room to see it.
  await expect(layer(page, 'Stress')).toBeVisible();
  await expect(layers(page).getByText('Compression')).toBeHidden();
  // Without results, nothing is wrong.
  await layer(page, 'Stress').click();
  await expect(page.locator('.hint')).not.toHaveText(/nothing stops/);
  await expect.poll(() => glows(page, 0.52, 0.35)).toBe(false);
  await showStress(page);
  await press(page, 'Undo');
  await expect(results(page)).toBeVisible();
});

test('analyses a member that crosses itself', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'The path needs a wide view.');
  await toggleTool(page, 'Build');
  await dragMouse(page, [0.07, 0.5], [0.5, 0.65]);
  // Each bend goes between the last one and the end.
  await dragMouse(page, [0.2, 0.545], [0.93, 0.5]);
  await dragMouse(page, [0.8, 0.545], [0.93, 0.3]);
  await dragMouse(page, [0.8, 0.406], [0.5, 0.3]);
  await toggleTool(page, 'Build');
  await showStress(page);
  await expect(results(page)).toBeVisible();
});

test('keeps saying why an edit was undone while results arrive', async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await toggleTool(page, 'Build');
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  await dragMouse(page, [0.07, 0.5], [0.5, 0.3]);
  await dragMouse(page, [0.285, 0.4], [0.93, 0.5]);
  await toggleTool(page, 'Build');
  await showStress(page);
  await expect(results(page)).toBeVisible();
  // The free end goes onto the line it came along, so the curve would turn straight back.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.5 * width, 0.3 * height);
  const drag = await startDrag(page, hasTouch, 0.5, 0.3);
  await drag.to(0.5, 0.5);
  await drag.lift();
  await expect(page.locator('.hint')).toHaveText(/turns back too sharply/);
  await expect(results(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.hint')).toHaveText(/turns back too sharply/);
});

test('hides results while a point is dragged', async ({ page, browserName, hasTouch }) => {
  test.skip(hasTouch && browserName !== 'chromium', 'Touch drags need the Chromium protocol.');
  await drawBridge(page);
  await showStress(page);
  await expect(results(page)).toBeVisible();
  await page.mouse.click(...beam(page));
  const drag = await startDrag(page, hasTouch, 0.915, 0.5);
  await drag.to(0.7, 0.5);
  await expect(results(page)).toBeHidden();
  // Back where it began, nothing has changed.
  await drag.to(0.915, 0.5);
  await drag.lift();
  await expect(results(page)).toBeVisible();
});

test('analyses an edit only once its shapes are known to be possible', async ({ page }) => {
  // Holds back questions about shapes, and counts those to the solver, which has a worker of its own.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    const waiting: (() => void)[] = [];
    const state = { hold: false, analyses: 0 };
    Object.assign(window, { state });
    const solvers = new WeakSet<Worker>();
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (String(url).includes('analysis-worker')) solvers.add(this);
      }
    };
    Worker.prototype.postMessage = function (this: Worker, ...message: [object]) {
      if (solvers.has(this)) state.analyses++;
      else if (state.hold) {
        waiting.push(() => send.apply(this, message));
        return;
      }
      send.apply(this, message);
    };
    window.addEventListener('release', () => {
      state.hold = false;
      for (const run of waiting.splice(0)) run();
    });
  });
  const analyses = () =>
    page.evaluate(() => (window as unknown as { state: { analyses: number } }).state.analyses);
  await page.reload();
  await drawBridge(page);
  await showStress(page);
  await expect(results(page)).toBeVisible();
  expect(await analyses()).toBe(1);
  await page.mouse.click(...beam(page));
  await page.evaluate(() => {
    (window as unknown as { state: { hold: boolean } }).state.hold = true;
  });
  await press(page, 'Higher');
  await page.waitForTimeout(300);
  // Until there are new results, the last ones stay.
  await expect(results(page)).toBeVisible();
  expect(await analyses()).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('release')));
  await expect.poll(analyses).toBe(2);
  await expect(results(page)).toBeVisible();
});

test('strain takes the place of stress, with a scale of its own, also in Test', async ({
  page,
}) => {
  await drawBridge(page);
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(results(page)).toBeVisible();
  // Overloaded, so striped.
  await expect.poll(() => seen(page)).toEqual({ red: true, stripes: true });
  await layer(page, 'Strain').click();
  await expect(layer(page, 'Strain')).toHaveAttribute('aria-pressed', 'true');
  await expect(layer(page, 'Stress')).toHaveAttribute('aria-pressed', 'false');
  await expect(layers(page).getByText('Longer')).toBeVisible();
  await expect(layers(page).getByText('Tension')).toBeHidden();
  await expect(
    layers(page)
      .getByText(/^0\.0\d+%$/)
      .first(),
  ).toBeVisible();
  // Strain has no limit to mark.
  await expect.poll(async () => (await seen(page)).stripes).toBe(false);
  // The top of the beam is pulled longer where it leaves the bank.
  const reddest = async () => {
    const colours = await Promise.all(
      // On the front face, just under the road surface.
      [0.2, 0.24, 0.28].flatMap((x) =>
        [0.47, 0.476, 0.482, 0.488, 0.494].map((y) => colourAt(page, x, y)),
      ),
    );
    return Math.max(...colours.map(([r, , b]) => r - b));
  };
  await expect.poll(reddest).toBeGreaterThan(30);
  await press(page, 'Test');
  await expect(page.getByRole('slider', { name: 'Time' })).toBeVisible();
  await expect(layers(page).getByText('Longer')).toBeVisible();
  await layer(page, 'Stress').click();
  await expect(layer(page, 'Strain')).toHaveAttribute('aria-pressed', 'false');
  await expect(layers(page).getByText('Tension')).toBeVisible();
});

test('Fit shows the same with stress as without', async ({ page }) => {
  await drawBridge(page);
  // Much taller than the ground, and with bracing in between.
  await toggleTool(page, 'Build');
  for (const x of [0.4, 0.6]) {
    await dragMouse(page, [x, 0.5], [x, 0.25]);
    await press(page, 'Done');
  }
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(results(page)).toBeVisible();
  await press(page, 'Fit');
  await layer(page, 'Stress').click();
  await expect(results(page)).toBeHidden();
  await page.waitForTimeout(600);
  const fitted = await screenshot(page);
  await press(page, 'Fit');
  expect((await screenshot(page)).equals(fitted)).toBe(true);
});
