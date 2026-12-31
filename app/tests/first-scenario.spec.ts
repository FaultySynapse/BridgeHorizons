import { expect, type Page, test } from '@playwright/test';
<<<<<<< HEAD
import { press, screenshot, showStress, startDrag, toggleTool } from './drawing';
=======
import { press, screenshot, showStress, startDrag, wholeTest } from './drawing';
>>>>>>> origin/main

const timeline = (page: Page) => page.getByRole('slider', { name: 'Time' });

/** The view between the banks, without the panels around it. */
async function picture(page: Page): Promise<string> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: width * 0.2, y: height * 0.42, width: width * 0.6, height: height * 0.16 };
  return (await screenshot(page, { clip })).toString('base64');
}

/** The whole loop of the game, with a finger where the device has a touch screen. */
test('a curved bridge can be drawn, checked and tested', async ({
  page,
  browserName,
  hasTouch,
}) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };

  await toggleTool(page, 'Build');
  await page.getByRole('combobox', { name: 'Material' }).selectOption('steel');
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('smooth');
  // One metre up in the middle, which is about this much of the width of the view.
  const rise = (0.86 * width) / 24 / height;
  // Playwright can drag a finger only in Chromium.
  const touch = hasTouch && browserName === 'chromium';
  for (const [x, toX, toY] of [
    [0.07, 0.93, 0.5],
    [0.5, 0.5, 0.5 - rise],
  ] as const) {
    const drag = await startDrag(page, touch, x, 0.5);
    await drag.to(toX, toY);
    await drag.lift();
    await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  }
  await press(page, 'Done');
  await page.keyboard.press('Escape');

  const built = await picture(page);
  await showStress(page);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();
  // Its own weight colours it.
  await expect.poll(() => picture(page)).not.toBe(built);

  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  const end = await wholeTest(page);
  await press(page, 'Pause');
  await timeline(page).fill('2');
  const early = await picture(page);
  await timeline(page).fill('4');
  await expect.poll(() => picture(page)).not.toBe(early);
  await timeline(page).fill(end);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
});
