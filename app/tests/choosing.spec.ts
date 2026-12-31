import { expect, type Page, test } from '@playwright/test';
import { choices, choose, draw, drawStrongBridge, settledCost, startDrag } from './drawing';

// The list that opens where a press could mean several things.

const hint = (page: Page) => page.locator('.hint');
const cost = (page: Page) => page.getByText(/^Cost /);
const material = (page: Page) => page.getByRole('combobox', { name: 'Material' });
const remove = (page: Page) => page.getByRole('button', { name: 'Delete member' });

/** Presses the view where both members rest on the left bank, clear of their ends. */
async function pressBoth(page: Page, hasTouch: boolean): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const [x, y] = [0.15 * width, 0.505 * height];
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await drawStrongBridge(page);
  await draw(page, 0.07, 0.6, 0.5, 'timber');
  // Until both are drawn, a press means the first.
  await settledCost(page);
  await page.keyboard.press('Escape');
  await expect(remove(page)).toBeHidden();
});

test('a press where members overlap offers them, and selects the one that is picked', async ({
  page,
  hasTouch,
}) => {
  await pressBoth(page, hasTouch);
  await expect(choices(page).getByRole('button')).toHaveText([/^Timber member/, /^Steel member/]);
  await expect(hint(page)).toHaveText(/Pick one$/);
  await expect(remove(page)).toBeHidden();
  await choose(page, /^Steel member/);
  await expect(choices(page)).toBeHidden();
  await expect(material(page)).toHaveValue('steel');
  // The place that was pressed is on the path of what is selected now, and still means both.
  await pressBoth(page, hasTouch);
  await choose(page, /^Timber member/);
  await expect(material(page)).toHaveValue('timber');
  await pressBoth(page, hasTouch);
  await page.keyboard.press('Escape');
  await expect(choices(page)).toBeHidden();
  await expect(material(page)).toHaveValue('timber');
});

test('a finger slides over the list and picks where it lifts', async ({ page, hasTouch }) => {
  await pressBoth(page, hasTouch);
  const rows = choices(page).getByRole('button');
  const middle = async (index: number): Promise<[number, number]> => {
    const box = await rows.nth(index).boundingBox();
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    if (!box) throw new Error('No such row');
    return [(box.x + box.width / 2) / width, (box.y + box.height / 2) / height];
  };
  const finger = await startDrag(page, hasTouch, ...(await middle(0)));
  await expect(rows.nth(0)).toHaveClass('lit');
  await finger.to(...(await middle(1)));
  await expect(rows.nth(1)).toHaveClass('lit');
  await expect(rows.nth(0)).not.toHaveClass('lit');
  // Also when it comes back to where it began.
  await finger.to(...(await middle(0)));
  await finger.lift();
  await expect(material(page)).toHaveValue('timber');
  await expect(choices(page)).toBeHidden();
  await page.waitForTimeout(500);
  await pressBoth(page, hasTouch);
  const other = await startDrag(page, hasTouch, ...(await middle(0)));
  await other.to(...(await middle(1)));
  await other.lift();
  await expect(choices(page)).toBeHidden();
  await expect(material(page)).toHaveValue('steel');
  // The keys still work after that.
  await page.waitForTimeout(500);
  await pressBoth(page, hasTouch);
  await rows.nth(0).press('Enter');
  await expect(material(page)).toHaveValue('timber');
});

test('the keys can pick from the list', async ({ page, hasTouch }) => {
  await pressBoth(page, hasTouch);
  const row = choices(page).getByRole('button', { name: /^Timber/ });
  await row.focus();
  await expect(row).toHaveClass('lit');
  await page.keyboard.press('Enter');
  await expect(material(page)).toHaveValue('timber');
  await expect(page.locator('.member :focus')).toBeVisible();
});

test('pressing a point again swaps its menu for the list, and picking the point brings it back', async ({
  page,
  hasTouch,
}) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  // One that begins inside the bank.
  await draw(page, 0.13, 0.93, 0.5, 'steel');
  const pressEnd = async () => {
    if (hasTouch) await page.touchscreen.tap(0.13 * width, 0.5 * height);
    else await page.mouse.click(0.13 * width, 0.5 * height);
  };
  const menu = page.getByRole('group', { name: 'Point' });
  await pressEnd();
  await expect(menu).toBeVisible();
  await expect(choices(page)).toBeHidden();
  await pressEnd();
  await expect(menu).toBeHidden();
  // Which of the members is nearest depends on the size of the view.
  await expect(choices(page).getByRole('button')).toHaveText([
    /^Point 1 of 2/,
    /member/,
    /member/,
    /member/,
  ]);
  // Where the menu then puts a button. The press must not reach that.
  const before = await page.locator('.member output.heights').textContent();
  const row = choices(page).getByRole('button', { name: /^Point 1/ });
  const box = await row.boundingBox();
  if (!box) throw new Error('No row');
  const place = { x: 0.6 * box.width, y: 12 };
  if (hasTouch) await row.tap({ position: place });
  else await row.dblclick({ position: place });
  await expect(menu).toBeVisible();
  await expect(choices(page)).toBeHidden();
  await expect(page.locator('.member output.heights')).toHaveText(before ?? '');
});

test('the list goes when the screen turns, and leaves the controls free on a small one', async ({
  page,
  hasTouch,
}) => {
  await pressBoth(page, hasTouch);
  await expect(choices(page)).toBeVisible();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(choices(page)).toBeHidden();
  // The view starts out with the whole bridge in it.
  await page.reload();
  await expect(cost(page)).not.toHaveText('Cost $0');
  await pressBoth(page, hasTouch);
  await expect(choices(page)).toBeVisible();
  const list = await choices(page).boundingBox();
  const tools = await page.locator('.toolbar.tools').boundingBox();
  expect((list?.y ?? 0) + (list?.height ?? 0)).toBeLessThanOrEqual(tools?.y ?? 0);
});
