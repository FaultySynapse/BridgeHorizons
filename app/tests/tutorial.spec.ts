import { expect, type Page, test } from '@playwright/test';
import {
  dragMouse,
  draw,
  press,
  settledCost,
  startAnew,
  startDrag,
  toggleTool,
  wholeTest,
} from './drawing';

const map = (page: Page) => page.getByRole('dialog', { name: 'Scenarios' });
const timeline = (page: Page) => page.getByRole('slider', { name: 'Time' });
const next = (page: Page) => page.getByRole('link', { name: /^Next: / });

const ALL = ['Build', 'Joint', 'Shape', 'Pattern', 'Trim', 'Select', 'Loads'];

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
  // Thin steel takes longer than the rest.
  await timeline(page).fill(await wholeTest(page, 50_000));
}

async function openMap(page: Page): Promise<void> {
  // It opens by itself after a pass, and stays open once it is.
  if (!(await page.locator('.goals').isVisible())) await press(page, 'Scenario');
  await press(page, 'All scenarios');
  await expect(map(page)).toBeVisible();
}

/** Where a place in metres is, as fractions of the view. */
function fromMetres(page: Page, x: number, y: number): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  return [0.5 + x / METRES, 0.5 - (y * width) / METRES / height];
}

async function pressAt(page: Page, hasTouch: boolean, x: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const [left, top] = fromMetres(page, x, y);
  if (hasTouch) await page.touchscreen.tap(left * width, top * height);
  else await page.mouse.click(left * width, top * height);
}

/** Opens a lesson that starts with something built, which does not pass yet. */
async function enter(page: Page, id: string): Promise<void> {
  await startAnew(page);
  await page.goto(`./?scenario=${id}`);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
}

async function expectPass(page: Page, next: string): Promise<void> {
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Passed/);
  await expect(page.getByRole('link', { name: `Next: ${next}` })).toBeVisible();
}

const dollars = async (page: Page) => Number((await settledCost(page)).replace(/\D/g, ''));

test('a new player draws a plank, makes it thicker, and goes on to the next', async ({
  page,
  hasTouch,
}) => {
  await startAnew(page);
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  // Selecting by painting only makes things easier, so it is always there.
  expect(await offered(page)).toEqual(['Build', 'Select']);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeHidden();

  await press(page, 'Build');
  // One material and one curve leave nothing to pick.
  expect(await offered(page)).toEqual(['Back']);
  const drag = await startDrag(page, hasTouch, 0.12, 0.5);
  await drag.to(0.88, 0.5);
  await drag.lift();
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect
    .poll(() => offered(page))
    .toEqual(['Done', 'Lower', 'Height 0.5 m', 'Higher', 'Delete member']);
  await runTest(page);
  await expect(page.locator('.verdict')).toHaveText(/^Not passed/);
  await expect(next(page)).toHaveCount(0);
  await press(page, 'Design');
  await press(page, 'Higher');
  await expectPass(page, 'Arch');
  // It opens by itself, and says nothing of what the lesson leaves out.
  const about = page.getByRole('region', { name: 'Scenario', exact: true });
  await expect(about).toContainText('Plank');
  await expect(about).not.toContainText(/No steel|Materials and joints|Achievements/);
  await next(page).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/scenario=arch$/);
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await press(page, 'Manual');
  const manual = page.getByRole('dialog', { name: 'Manual' });
  await manual.getByRole('tab', { name: 'Materials' }).click();
  await expect(manual.getByText('You can build with these here: concrete.')).toBeVisible();
});

test('the tutorial can be skipped at any time, for a level with every tool', async ({ page }) => {
  await startAnew(page);
  await page.goto('./');
  await page.getByRole('link', { name: 'Skip tutorial' }).click();
  await expect(page).toHaveURL(/scenario=first-crossing$/);
  await expect(page.getByText('Cost $0')).toBeVisible();
  expect(await offered(page)).toEqual(ALL);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Skip tutorial' })).toBeHidden();
  // The game goes on there, and the lessons stay on the map without anything to earn.
  await page.goto('./');
  await openMap(page);
  await expect(map(page).locator('[aria-current]')).toContainText('First crossing');
  const tutorial = map(page).getByRole('region', { name: 'Tutorial' });
  await expect(tutorial.getByRole('listitem')).toHaveCount(10);
  await expect(tutorial.getByRole('list', { name: 'Achievements' })).toHaveCount(0);
  await tutorial.getByRole('link', { name: 'Truss' }).click();
  await expect(page).toHaveURL(/scenario=truss$/);
  await openMap(page);
  await map(page).getByRole('link', { name: 'Skip tutorial' }).click();
  await expect(page).toHaveURL(/scenario=first-crossing$/);
});

test('Arch takes a beam that is bent up', async ({ page, hasTouch }) => {
  await enter(page, 'arch');
  const bend = await startDrag(page, hasTouch, ...fromMetres(page, 0, 0));
  await bend.to(...fromMetres(page, 0, 3));
  await bend.lift();
  await expectPass(page, 'Weak link');
});

test('Weak link shows its stress, and takes a thicker middle', async ({ page, hasTouch }) => {
  await enter(page, 'weak-link');
  expect(await offered(page)).toEqual(['Select', 'Loads']);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();
  await pressAt(page, hasTouch, 0, 0);
  await press(page, 'Higher');
  await press(page, 'Higher');
  await expectPass(page, 'Thick and thin');
});

test('Thick and thin takes another height profile', async ({ page }) => {
  await enter(page, 'thick-and-thin');
  await expect(page.getByRole('img', { name: 'Over budget' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Height profile' }).selectOption('arched');
  await expect(page.getByRole('img', { name: 'Over budget' })).toBeHidden();
  await expectPass(page, 'Hang it');
});

test('Hang it offers only cable, and two of them hold the deck', async ({ page }) => {
  await enter(page, 'hang-it');
  expect(await offered(page)).toEqual(['Build', 'Select']);
  for (const x of [-4, 4]) {
    await toggleTool(page, 'Build');
    await dragMouse(page, fromMetres(page, x, 4.4), fromMetres(page, x, 0));
  }
  await expectPass(page, 'Which road');
});

test('Which road takes the arch for the road', async ({ page, hasTouch }) => {
  await enter(page, 'which-road');
  // The tie is in hand.
  await expect.poll(() => offered(page)).toEqual(['Done', 'Road', 'Delete member']);
  await press(page, 'Done');
  await pressAt(page, hasTouch, 0, 2);
  await press(page, 'Road');
  await expectPass(page, 'Slipping');
});

test('Slipping takes joints that hold', async ({ page }) => {
  await enter(page, 'slipping');
  expect(await offered(page)).toEqual(['Joint', 'Select']);
  await toggleTool(page, 'Joint');
  await press(page, 'Paint select');
  await dragMouse(page, fromMetres(page, -16, -0.8), fromMetres(page, 16, -0.8));
  const type = page.getByRole('combobox', { name: 'Joint type' });
  await expect(type).toHaveValue('slide');
  await type.selectOption('bolted');
  await expectPass(page, 'Stepping stone');
});

test('Stepping stone takes a round block on the pier', async ({ page, hasTouch }) => {
  await enter(page, 'stepping-stone');
  expect(await offered(page)).toEqual(['Shape', 'Select']);
  await toggleTool(page, 'Shape');
  await pressAt(page, hasTouch, 0, -2);
  await expect(page.getByText('Size 0.5 m')).toBeVisible();
  // The dot that changes its size is 2 m past its side.
  const size = await startDrag(page, hasTouch, ...fromMetres(page, 2.25, -2));
  await size.to(...fromMetres(page, 4.1, -2));
  await size.lift();
  await expectPass(page, 'Truss');
});

test('Truss takes a pattern between its two members', async ({ page, hasTouch }) => {
  await enter(page, 'truss');
  expect(await offered(page)).toEqual(['Pattern', 'Select']);
  await toggleTool(page, 'Pattern');
  await pressAt(page, hasTouch, 0, 0);
  await expect(page.locator('.hint')).toBeHidden();
  // The gap is narrower than in the others, so all of it shows larger.
  await pressAt(page, hasTouch, 2, -3.4);
  await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
  await expectPass(page, 'Loose ends');
});

test('Loose ends takes the ends of its hangers off, and leads on to the levels', async ({
  page,
  hasTouch,
}) => {
  await enter(page, 'loose-ends');
  expect(await offered(page)).toEqual(['Trim', 'Select']);
  await toggleTool(page, 'Trim');
  for (const x of [-4, 4]) {
    const before = await dollars(page);
    await pressAt(page, hasTouch, x, -2.5);
    await expect.poll(() => dollars(page)).toBeLessThan(before);
  }
  await expectPass(page, 'First crossing');
});

test('First crossing takes a beam that is thick at the banks and thin in the middle', async ({
  page,
}) => {
  await startAnew(page);
  await page.goto('./?scenario=first-crossing');
  await expect(page.getByText('Cost $0')).toBeVisible();
  // A metre or two onto each bank. Further costs more, for nothing.
  await draw(page, 0.14, 0.86, 0.5, 'timber');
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
  await openMap(page);
  await press(page, 'Dev mode');
  await press(page, 'Unlock all');
  await press(page, 'Close');
  expect(await offered(page)).toEqual(['Build', 'Select']);
  await openMap(page);
  await press(page, 'All tools here');
  await expect(map(page).getByRole('button', { name: 'All tools here' })).toBeHidden();
  await press(page, 'Close');
  expect(await offered(page)).toEqual(ALL);
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible();

  // Nothing is taken away before the player leaves.
  await openMap(page);
  await press(page, 'Leave dev mode');
  await press(page, 'Close');
  expect(await offered(page)).toEqual(ALL);
});

test('a lesson starts afresh each time, and undo keeps what was there', async ({ page }) => {
  await startAnew(page);
  await page.goto('./?scenario=arch');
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
