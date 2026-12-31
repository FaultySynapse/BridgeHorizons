import { expect, type Page, test } from '@playwright/test';
import { press, startAnew, startDrag, wholeTest } from './drawing';

const map = (page: Page) => page.getByRole('dialog', { name: 'Scenarios' });
const timeline = (page: Page) => page.getByRole('slider', { name: 'Time' });
const next = (page: Page) => page.getByRole('link', { name: /^Next: / });

/** The names of the buttons and pickers in the bar, without those that are always there. */
async function offered(page: Page): Promise<string[]> {
  const names = await page
    .locator('.tools')
    .locator('button:visible, select:visible')
    .evaluateAll((all) =>
      all.map((one) => one.getAttribute('aria-label') ?? one.textContent ?? ''),
    );
  return names.filter((name) => !['Undo', 'Redo', 'Fit'].includes(name));
}

async function runTest(page: Page): Promise<void> {
  await press(page, 'Test');
  await expect(timeline(page)).toBeVisible();
  await timeline(page).fill(await wholeTest(page));
}

async function openMap(page: Page): Promise<void> {
  await press(page, 'Goals');
  await press(page, 'Scenarios');
  await expect(map(page)).toBeVisible();
}

test('a new player learns to draw, then to make it thicker, and then has a challenge', async ({
  page,
  hasTouch,
}) => {
  await startAnew(page);
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(['Build']);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeHidden();

  await press(page, 'Build');
  // One material and one curve leave nothing to pick.
  expect(await offered(page)).toEqual(['Back']);
  const drag = await startDrag(page, hasTouch, 0.12, 0.5);
  await drag.to(0.88, 0.5);
  await drag.lift();
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  expect(await offered(page)).toEqual(['Done', 'Delete member']);
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
  await next(page).click();

  await expect(page).toHaveURL(/scenario=stiffer-plank$/);
  // The plank is there and selected already, and breaks.
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect.poll(() => offered(page)).toEqual(['Done', 'Lower', 'Height 0.3 m', 'Higher']);
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Not passed/);
  await expect(next(page)).toHaveCount(0);
  await press(page, 'Design');
  for (let i = 0; i < 4; i++) await press(page, 'Higher');
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
  await next(page).click();

  await expect(page).toHaveURL(/scenario=first-crossing$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(['Build']);
});

test('a lesson can be skipped, and what it teaches is there in earlier challenges', async ({
  page,
}) => {
  await startAnew(page);
  await page.goto('./');
  await openMap(page);
  await expect(map(page).getByRole('button', { name: /^Skip/ })).toHaveCount(1);
  await press(page, 'Skip Plank');
  await expect(map(page).getByRole('link', { name: 'Stiffer plank' })).toBeFocused();
  await press(page, 'Skip Stiffer plank');
  await map(page).getByRole('link', { name: 'First crossing' }).click();
  await expect(page).toHaveURL(/scenario=first-crossing$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(['Build']);
});

test('dev mode gives every tool, in a lesson only when asked', async ({ page }) => {
  await startAnew(page);
  await page.goto('./');
  const all = ['Build', 'Joint', 'Shape', 'Pattern', 'Trim', 'Select', 'Loads'];
  await openMap(page);
  await press(page, 'Dev mode');
  await press(page, 'Unlock all');
  await press(page, 'Close');
  expect(await offered(page)).toEqual(['Build']);
  await openMapAgain(page);
  await press(page, 'All tools here');
  await expect(map(page).getByRole('button', { name: 'All tools here' })).toBeHidden();
  await press(page, 'Close');
  expect(await offered(page)).toEqual(all);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();

  await page.goto('./?scenario=first-crossing');
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(all);
});

/** The goals are still open from last time. */
async function openMapAgain(page: Page): Promise<void> {
  await press(page, 'Scenarios');
  await expect(map(page)).toBeVisible();
}

test('a lesson starts afresh each time, and undo keeps what was there', async ({ page }) => {
  await startAnew(page);
  await page.addInitScript(() => window.localStorage.setItem('bridge-horizons.dev.1', 'unlocked'));
  await page.goto('./?scenario=stiffer-plank');
  const height = page.locator('.member output.heights');
  await expect(height).toHaveText('Height 0.3 m');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await press(page, 'Higher');
  await expect(height).not.toHaveText('Height 0.3 m');
  await page.reload();
  await expect(height).toHaveText('Height 0.3 m');
});
