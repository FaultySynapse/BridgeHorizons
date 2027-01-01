import { expect, type Page, test } from '@playwright/test';
import {
  dragMouse,
  draw,
  openPassing,
  press,
  startAnew,
  startDrag,
  toggleTool,
  wholeTest,
} from './drawing';

const map = (page: Page) => page.getByRole('dialog', { name: 'Scenarios' });
const timeline = (page: Page) => page.getByRole('slider', { name: 'Time' });
const next = (page: Page) => page.getByRole('link', { name: /^Next: / });

/** About as much as fits across the view in the lessons over 24 m. */
const METRES = 39;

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
  // It opens by itself after a pass, and stays open once it is.
  if (!(await page.locator('.goals').isVisible())) await press(page, 'Scenario');
  await press(page, 'All scenarios');
  await expect(map(page)).toBeVisible();
}

const BUILT = ['Done', 'Lower', 'Height 0.5 m', 'Higher', 'Delete member'];

test('a new player learns to draw and to make it thicker, and goes on to the next', async ({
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
  await expect.poll(() => offered(page)).toEqual(BUILT);
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Not passed/);
  await expect(next(page)).toHaveCount(0);
  await press(page, 'Design');
  await press(page, 'Higher');
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
  // It opens by itself, and says nothing of what the lesson leaves out.
  const about = page.getByRole('region', { name: 'Scenario', exact: true });
  await expect(about).toContainText('Plank');
  await expect(about).not.toContainText(/No steel|Materials and joints/);
  await next(page).focus();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/scenario=first-crossing$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  // It brings loads and the layers.
  expect(await offered(page)).toEqual(['Build', 'Loads']);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();
  await press(page, 'Manual');
  const manual = page.getByRole('dialog', { name: 'Manual' });
  await manual.getByRole('tab', { name: 'Materials' }).click();
  await expect(manual.getByText('You can build with these here: timber.')).toBeVisible();
});

test('a lesson can be skipped, and leads on to the next', async ({ page }) => {
  await startAnew(page);
  await page.goto('./');
  await openMap(page);
  await expect(map(page).getByRole('button', { name: /^Skip/ })).toHaveCount(1);
  await press(page, 'Skip Plank');
  await expect(map(page).getByRole('link', { name: 'First crossing' })).toBeFocused();
  await map(page).getByRole('link', { name: 'First crossing' }).click();
  await expect(page).toHaveURL(/scenario=first-crossing$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(['Build', 'Loads']);
});

test('a challenge has what it brings, and the next one keeps it', async ({ page }) => {
  await startAnew(page, 'plank', 'prop-it-up', 'first-crossing');
  await page.goto('./?scenario=heavy-load');
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(['Build', 'Loads']);
  await press(page, 'Build');
  const material = page.getByRole('combobox', { name: 'Material' });
  await expect(material.getByRole('option')).toHaveText(['Concrete', 'Timber']);
  // Not in the one before it, until this one is passed.
  await page.goto('./?scenario=first-crossing');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await press(page, 'Build');
  await expect(material).toBeHidden();
});

test('First crossing takes a beam that is thick at the banks and thin in the middle', async ({
  page,
}) => {
  await startAnew(page, 'plank');
  await page.goto('./?scenario=first-crossing');
  await expect(page.getByText('Cost $0')).toBeVisible();
  // A metre or two onto each bank. Further costs more, for nothing.
  await draw(page, 0.14, 0.86, 0.5);
  const over = page.getByRole('img', { name: 'Over budget' });
  await expect(over).toBeVisible();
  const height = page.locator('.member output.heights');
  while ((await height.textContent()) !== 'Height 0.3 m') await press(page, 'Lower');
  await expect(over).toBeVisible();
  await page.getByRole('combobox', { name: 'Height profile' }).selectOption('arched');
  await expect(over).toBeHidden();
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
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
  await openMap(page);
  await press(page, 'All tools here');
  await expect(map(page).getByRole('button', { name: 'All tools here' })).toBeHidden();
  await press(page, 'Close');
  expect(await offered(page)).toEqual(all);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();

  // Nothing is taken away before the player leaves.
  await openMap(page);
  await press(page, 'Lock again');
  await press(page, 'Close');
  expect(await offered(page)).toEqual(all);
  await openMap(page);
  await press(page, 'Unlock all');

  await page.goto('./?scenario=first-crossing');
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(all);
});

test('a lesson starts afresh each time, and undo keeps what was there', async ({ page }) => {
  await startAnew(page);
  await page.addInitScript(() => window.localStorage.setItem('bridge-horizons.dev.1', 'unlocked'));
  await page.goto('./?scenario=prop-it-up');
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).toBeVisible();
  const before = await cost.innerText();
  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeDisabled();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(width / 2, height / 2);
  await press(page, 'Delete member');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await press(page, 'Undo');
  await expect(cost).toHaveText(before);
  await expect(undo).toBeDisabled();
  await page.reload();
  await expect(cost).toHaveText(before);
});

test('a bridge of a material that is not learned yet stays, and can still change', async ({
  page,
}) => {
  await startAnew(page, 'plank');
  const stations = [-11, 11].map((x) => ({ position: { x, y: 0 }, height: 0.3 }));
  const design = { members: [{ material: 'steel', curve: 'straight', stations }], joints: [] };
  await page.addInitScript(
    (text) => window.localStorage.setItem('bridge-horizons.design.1.first-crossing', text),
    JSON.stringify(design),
  );
  await page.goto('./?scenario=first-crossing');
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).toBeVisible();
  const before = await cost.innerText();
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(width / 2, height / 2);
  await expect.poll(() => offered(page)).toContain('Higher');
  await expect(page.getByRole('combobox', { name: 'Material' })).toBeHidden();
  await expect(cost).toHaveText(before);
  await press(page, 'Higher');
  await expect(cost).not.toHaveText(before);
});

test('the way on follows what is skipped on the map', async ({ page }) => {
  await startAnew(page, 'plank');
  await page.goto('./');
  await openPassing(page);
  await runTest(page);
  await expect(page.getByRole('link', { name: 'Next: Prop it up' })).toBeVisible();
  await openMap(page);
  await press(page, 'Skip Prop it up');
  await press(page, 'Close');
  await expect(page.getByRole('link', { name: 'Next: Heavy load' })).toBeVisible();
  await expect(page.locator('.hint')).not.toContainText('New scenario');
});

test('Which road only lets the player choose the road', async ({ page }) => {
  await startAnew(page, 'plank', 'first-crossing', 'prop-it-up', 'heavy-load');
  await page.goto('./?scenario=which-road');
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).toBeVisible();
  const before = await cost.innerText();
  // The tie is in hand, and no key gets rid of it.
  await expect.poll(() => offered(page)).toEqual(['Done', 'Road']);
  await page.keyboard.press('Delete');
  await expect(cost).toHaveText(before);
  await press(page, 'Done');
  expect(await offered(page)).toEqual([]);
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Not passed/);
  await press(page, 'Design');
  // The top of the arch, which is the same number of metres above the middle on every screen.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const metre = width / METRES;
  await page.mouse.click(width / 2, height / 2 - 2 * metre);
  await press(page, 'Road');
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
});

test('Hang it offers only cable, and two of them hold the deck', async ({ page }) => {
  await startAnew(
    page,
    'plank',
    'first-crossing',
    'prop-it-up',
    'heavy-load',
    'which-road',
    'middle-pier',
  );
  await page.goto('./?scenario=hang-it');
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  expect(await offered(page)).toEqual(['Build']);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const metre = width / METRES;
  for (const x of [-4, 4]) {
    const at = 0.5 + (x * metre) / width;
    await toggleTool(page, 'Build');
    await dragMouse(page, [at, 0.5 - (4.4 * metre) / height], [at, 0.5]);
  }
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
});
