import { expect, type Page, type PageScreenshotOptions } from '@playwright/test';
import { OPEN_LEVELS } from './open-levels';

/** Presses the button with exactly this name. */
export const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

type ToolName = 'Build' | 'Joint' | 'Shape' | 'Pattern' | 'Trim' | 'Select' | 'Loads';

/** What says which tool is active. It is hidden while none is, or while something is in hand. */
export const activeTool = (page: Page) => page.locator('.active-tool');

/** The button that leads back to all of the tools, whether something is in hand or not. */
export const wayBack = (page: Page) => page.getByRole('button', { name: /^(Back|Done)$/ });

/**
 * Picks up a tool, after leaving any other and letting go of what is in hand, or puts it down if it is
 * the active one.
 */
export async function toggleTool(page: Page, name: ToolName): Promise<void> {
  const active = activeTool(page);
  // The narrowest phones have no room for it, so whether it shows does not tell.
  const isActive = await active.evaluate((element) => !(element as HTMLElement).hidden);
  const before = isActive ? await active.textContent() : null;
  if (await wayBack(page).isVisible()) await wayBack(page).click();
  if (before !== name) await press(page, name);
}

/** The list that opens where a press could mean several things. */
export const choices = (page: Page) => page.getByRole('group', { name: 'What to pick here' });

/** Picks the first with such a name from that list. */
export async function choose(page: Page, name: RegExp): Promise<void> {
  await choices(page).getByRole('button', { name }).first().click();
}

/** Waits until the view shows everything that happened so far, which takes it until the next frame. */
export const drawn = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

/** Takes a picture of what is drawn. Without the wait, it could show what was there before. */
export async function screenshot(page: Page, options?: PageScreenshotOptions) {
  await drawn(page);
  return page.screenshot(options);
}

/** Fills up with what the page reports as errors, such as shaders that do not compile. */
export function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  return problems;
}

/**
 * Draws a level member between two places, given as fractions of the view, which leaves it selected. Without a material, it is of the one picked last.
 */
export async function draw(
  page: Page,
  from: number,
  to: number,
  y: number,
  material?: string,
): Promise<void> {
  await toggleTool(page, 'Build');
  if (material) await page.getByRole('combobox', { name: 'Material' }).selectOption(material);
  await dragMouse(page, [from, y], [to, y]);
}

/** Drags the mouse from one place to another, given as fractions of the view. */
export async function dragMouse(
  page: Page,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  const drag = await startDrag(page, false, ...from);
  await drag.to(...to);
  await drag.lift();
}

/** A concrete beam across the gap, which its own weight bends more than concrete can take. */
export const drawBridge = (page: Page, material?: string) => draw(page, 0.07, 0.93, 0.5, material);

/** A steel beam across the gap, which carries the van but is over the budget. */
export const drawStrongBridge = (page: Page) => drawBridge(page, 'steel');

/**
 * Opens First crossing with a saved bridge that passes it, clear of failure: of timber, and thicker at the
 * banks. Undo takes it away.
 */
export async function openPassing(page: Page): Promise<void> {
  const stations = [
    [-11, 0.4],
    [0, 0.2],
    [11, 0.4],
  ].map(([x, height]) => ({ position: { x, y: 0 }, height }));
  await page.evaluate(
    (text) => window.localStorage.setItem('bridge-horizons.design.1.first-crossing', text),
    JSON.stringify({ members: [{ material: 'timber', curve: 'straight', stations }], joints: [] }),
  );
  await page.goto('./?scenario=first-crossing');
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
}

/** A steel beam across the gap that is a metre high, so that there is room to press on its edges. */
export async function drawThickBridge(page: Page): Promise<void> {
  await drawStrongBridge(page);
  await thicken(page);
}

/** Makes the selected member a metre high, and says in how many steps. */
export async function thicken(page: Page): Promise<number> {
  const height = page.locator('.member output.heights');
  let steps = 0;
  for (; (await height.textContent()) !== 'Height 1 m'; steps++) await press(page, 'Higher');
  return steps;
}

/** The panel of layers, once there are results on screen for them. It is always there without. */
export const results = (page: Page) => page.locator('.layers[data-results="shown"]');

/** Shows stress under own weight, and any test loads. Nothing is selected afterwards. */
export async function showStress(page: Page): Promise<void> {
  await toggleTool(page, 'Loads');
  await toggleTool(page, 'Loads');
  const stress = page.getByRole('button', { name: 'Stress', exact: true });
  if ((await stress.getAttribute('aria-pressed')) === 'false') await stress.click();
}

/**
 * The cost of what was built, once it stays the same. Right after a drag it can still be that of a preview, because the
 * engine works in the background.
 */
export async function settledCost(page: Page): Promise<string> {
  const read = async () => (await page.getByText(/^Cost /).textContent()) ?? '';
  let last = '';
  await expect
    .poll(
      async () => {
        const before = last;
        last = await read();
        return last === before && last !== 'Cost $0';
      },
      { intervals: [400] },
    )
    .toBe(true);
  return last;
}

/** Whether a test is still being worked out. */
export const testing = (page: Page) => page.workers().some((w) => w.url().includes('test-worker'));

/** Waits until all of a test has been worked out and the timeline shows it, and returns its end. */
export async function wholeTest(page: Page, timeout = 20_000): Promise<string> {
  await expect.poll(() => testing(page), { timeout }).toBe(false);
  const timeline = page.getByRole('slider', { name: 'Time' });
  let end: string | null;
  do {
    end = await timeline.getAttribute('max');
    // It changes in every frame until it is done, but not always in the first.
    await drawn(page);
    await drawn(page);
  } while (end !== (await timeline.getAttribute('max')));
  // Sliders hold fewer digits, and could not be filled in with more. The timeline takes this as its end.
  return String(Math.floor(Number(end) * 1e10) / 1e10);
}

/** Whether a pixel has the colour of joints that fail. */
export async function isPurpleAt(page: Page, x: number, y: number): Promise<boolean> {
  const [red, green, blue] = await colourAt(page, x, y);
  return red > green + 40 && blue > green + 40;
}

/** Red, green and blue of a pixel, up to 255. */
export async function colourAt(
  page: Page,
  x: number,
  y: number,
): Promise<[number, number, number]> {
  const [colour = [0, 0, 0]] = await coloursDown(page, x, y, 1);
  return colour;
}

/** The same for every pixel in a line down from a place. */
export async function coloursDown(
  page: Page,
  x: number,
  y: number,
  height: number,
): Promise<[number, number, number][]> {
  const clip = { x: Math.round(x), y: Math.round(y), width: 1, height: Math.round(height) };
  const png = (await screenshot(page, { clip })).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, 1, image.height);
    return Array.from({ length: image.height }, (_, i): [number, number, number] => [
      pixels[4 * i] ?? 0,
      pixels[4 * i + 1] ?? 0,
      pixels[4 * i + 2] ?? 0,
    ]);
  }, png);
}

/** One press being dragged. Places are fractions of the view. */
export interface Drag {
  to(x: number, y: number): Promise<void>;
  lift(): Promise<void>;
}

/**
 * Presses the view to start a drag, with a finger where the device has a touch screen.
 *
 * Playwright can only tap a touch screen, so this sends touches through Chromium's own protocol. Other
 * browsers get a mouse.
 */
export async function startDrag(
  page: Page,
  hasTouch: boolean,
  x: number,
  y: number,
): Promise<Drag> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const start = { x: x * width, y: y * height };
  const finger = hasTouch && page.context().browser()?.browserType().name() === 'chromium';
  const pointer = await (finger ? pressFinger(page, start) : pressMouse(page, start));
  let from = start;
  return {
    async to(toX, toY) {
      const to = { x: toX * width, y: toY * height };
      const steps = 4;
      for (let i = 1; i <= steps; i++) {
        await pointer.move({
          x: from.x + ((to.x - from.x) * i) / steps,
          y: from.y + ((to.y - from.y) * i) / steps,
        });
      }
      from = to;
    },
    lift: pointer.lift,
  };
}

interface Place {
  x: number;
  y: number;
}

async function pressMouse(page: Page, at: Place) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return { move: (to: Place) => page.mouse.move(to.x, to.y), lift: () => page.mouse.up() };
}

async function pressFinger(page: Page, at: Place) {
  const browser = await page.context().newCDPSession(page);
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Place[]) => {
    await browser.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  await send('touchStart', [at]);
  return { move: (to: Place) => send('touchMove', [to]), lift: () => send('touchEnd', []) };
}

/** Lets a test keep messages to the engine waiting. Call it before the page loads. */
export async function holdEngine(page: Page) {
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
  const tell = (event: string) =>
    page.evaluate((name) => void window.dispatchEvent(new Event(name)), event);
  return { hold: () => tell('hold'), release: () => tell('release') };
}

/**
 * Holds back what a test of the bridge sends, as if it took long to work out. At first the app only
 * hears that it has begun. Call it before the page loads.
 */
export async function slowTest(page: Page) {
  await page.addInitScript(() => {
    const listen = Worker.prototype.addEventListener;
    const waiting: (() => void)[] = [];
    /** How many parts get through. */
    let parts = 0;
    Worker.prototype.addEventListener = function (this: Worker, type: string, listener: unknown) {
      const receive = listener as (event: Event) => void;
      const pass = (event: Event) => {
        const isPart = event instanceof MessageEvent && event.data?.type === 'part';
        if (isPart && parts-- <= 0) waiting.push(() => receive(event));
        else receive(event);
      };
      listen.call(this, type, type === 'message' ? pass : receive);
    };
    window.addEventListener('let-through', (event) => {
      parts = (event as CustomEvent<number>).detail;
      for (const run of waiting.splice(0, parts)) {
        parts--;
        run();
      }
    });
  });
  const letThrough = (parts: number) =>
    page.evaluate(
      (detail) => void window.dispatchEvent(new CustomEvent('let-through', { detail })),
      parts,
    );
  return { letThrough };
}

/** Starts with exactly these passes and their achievements. Call it before the page loads. */
export async function startAt(page: Page, progress: Record<string, string[]>): Promise<void> {
  const saved = Object.entries(progress).map(([id, achievements]) => [id, { achievements }]);
  await page.addInitScript(
    (text) => {
      // This also runs when the page moves on, which must not undo what happened since.
      if (window.sessionStorage.getItem('started')) return;
      window.sessionStorage.setItem('started', 'yes');
      window.localStorage.setItem('bridge-horizons.progress.1', text);
    },
    JSON.stringify({ passed: Object.fromEntries(saved), bought: {} }),
  );
}

/** Starts with these passes besides those that open every level, as if from an earlier visit. */
export async function startWith(page: Page, progress: Record<string, string[]>): Promise<void> {
  const levels = Object.keys(OPEN_LEVELS).map((id) => [id, []]);
  await startAt(page, { ...Object.fromEntries(levels), ...progress });
}

/** Starts with Heavy load left to pass, so that First crossing leads on to it. */
export async function startBeforeHeavyLoad(page: Page): Promise<void> {
  await startAnew(page, ...Object.keys(OPEN_LEVELS).filter((id) => id !== 'heavy-load'));
}

/** Opens the scenario with a heavy truck, which matters more beside the weight of a bridge than a car does. */
export async function openWithTruck(page: Page): Promise<void> {
  await startWith(page, { 'first-crossing': [] });
  await page.goto('./?scenario=heavy-load');
  await expect(page.getByText('Cost $0')).toBeVisible();
}

/** Starts as someone who has only passed these, or has never played. Call it before the page loads. */
export async function startAnew(page: Page, ...passed: string[]): Promise<void> {
  await page.addInitScript(() => {
    // Once, as below. Otherwise the game goes on in First crossing.
    if (!window.sessionStorage.getItem('started'))
      window.localStorage.removeItem('bridge-horizons.scenario.1');
  });
  await startAt(page, Object.fromEntries(passed.map((id) => [id, []])));
}
