import { expect, type Page, test } from '@playwright/test';
import { drawBridge, drawThickBridge, openWithTruck, press, showStress, thicken } from './drawing';

const reading = (page: Page) => page.locator('.reading:not(.held)');
const layer = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Layers' }).getByRole('button', { name });

/** Presses the front of the beam in the middle, near its top or its underside. */
async function pressBeam(page: Page, edge: 'top' | 'underside', across = 30): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // The beam is a metre high, and the view about `across` metres wide.
  const quarter = (0.35 * width) / across;
  await page.mouse.click(0.47 * width, height / 2 + (edge === 'top' ? -quarter : quarter));
}

const share = async (page: Page) => Number.parseInt(await reading(page).innerText(), 10);

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
});

test('a press while building reads out the stress there and still selects the member', async ({
  page,
}) => {
  await drawThickBridge(page);
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(layer(page, 'Stress')).toBeVisible();
  await expect(reading(page)).toBeHidden();
  await pressBeam(page, 'underside');
  await expect(reading(page)).toHaveText(/^\d+% tension$/);
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await page.keyboard.press('Escape');
  await pressBeam(page, 'top');
  await expect(reading(page)).toHaveText(/^\d+% compression$/);
  // It follows the layer, and goes when there is none.
  await layer(page, 'Strain').click();
  await expect(reading(page)).toHaveText(/^0\.0\d+% shorter$/);
  await layer(page, 'Strain').click();
  await expect(reading(page)).toBeHidden();
  await layer(page, 'Stress').click();
  await expect(reading(page)).toHaveText(/compression/);
  // A press on nothing puts it away.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.5 * width, 0.38 * height);
  await expect(reading(page)).toBeHidden();
  await pressBeam(page, 'top');
  await expect(reading(page)).toBeVisible();
  await press(page, 'Close layers');
  await expect(reading(page)).toBeHidden();
  // It does not come back with the results.
  await showStress(page);
  await expect(layer(page, 'Stress')).toBeVisible();
  await expect(reading(page)).toBeHidden();
});

test('a reading moves to a dot of the selected member, and goes when the member changes', async ({
  page,
}) => {
  await drawThickBridge(page);
  await showStress(page);
  await expect(layer(page, 'Stress')).toBeVisible();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.3 * width, height / 2 + (0.35 * width) / 30);
  await expect(reading(page)).toBeVisible();
  const before = (await reading(page).boundingBox())?.x ?? 0;
  // The small dot is in the middle.
  await page.mouse.click(0.5 * width, 0.5 * height);
  await expect
    .poll(async () => (await reading(page).boundingBox())?.x)
    .toBeGreaterThan(before + 0.1 * width);
  await press(page, 'Higher');
  await expect(page.getByText('Height 1.05 m')).toBeVisible();
  await expect(layer(page, 'Stress')).toBeVisible();
  await expect(reading(page)).toBeHidden();
});

test('a reading near the top of the screen stays on it', async ({ page }) => {
  await drawThickBridge(page);
  await page.keyboard.press('Escape');
  await showStress(page);
  await expect(layer(page, 'Stress')).toBeVisible();
  await pressBeam(page, 'underside');
  await page.keyboard.press('Escape');
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.move(0.5 * width, 0.6 * height);
  await page.mouse.down();
  await page.mouse.move(0.5 * width, 0.12 * height, { steps: 4 });
  await page.mouse.up();
  await expect(reading(page)).toBeVisible();
  await expect
    .poll(async () => (await reading(page).boundingBox())?.y ?? -1)
    .toBeGreaterThanOrEqual(0);
});

test('in Test the reading changes as the truck passes', async ({ page }) => {
  // Light, so that the truck matters.
  await openWithTruck(page);
  await drawBridge(page, 'timber');
  await thicken(page);
  await press(page, 'Test');
  const timeline = page.getByRole('slider', { name: 'Time' });
  await expect(timeline).toBeVisible();
  await expect.poll(async () => Number(await timeline.getAttribute('max'))).toBeGreaterThan(6);
  await press(page, 'Pause');
  await timeline.fill('0');
  await pressBeam(page, 'underside', 40);
  await expect(reading(page)).toHaveText(/tension/);
  const empty = await share(page);
  await timeline.fill('5.5');
  await expect.poll(() => share(page)).toBeGreaterThan(empty);
  await timeline.fill('0');
  await expect.poll(() => share(page)).toBe(empty);
  // Another test starts without it.
  await press(page, 'Design');
  await press(page, 'Test');
  await expect(timeline).toBeVisible();
  await expect(reading(page)).toBeHidden();
});

test('a reading stays with its piece when the bridge breaks', async ({ page }) => {
  await drawBridge(page);
  await press(page, 'Test');
  const timeline = page.getByRole('slider', { name: 'Time' });
  await expect(timeline).toBeVisible();
  await expect.poll(async () => Number(await timeline.getAttribute('max'))).toBeGreaterThan(1);
  await press(page, 'Pause');
  await timeline.fill('0');
  await pressBeam(page, 'underside');
  await expect(reading(page)).toBeVisible();
  const start = (await reading(page).boundingBox())?.y ?? 0;
  await timeline.fill('0.9');
  await expect.poll(async () => (await reading(page).boundingBox())?.y).toBeGreaterThan(start + 5);
});
