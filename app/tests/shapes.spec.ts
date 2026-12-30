import { expect, type Page, test } from '@playwright/test';
import { press, startDrag } from './drawing';

const cost = (page: Page) => page.getByText(/^Cost /);
const width = (page: Page) => page.getByText(/^Width /);
const shape = (page: Page) => page.getByRole('combobox', { name: 'Shape' });

/** The view is about 33 m wide, so this is about 6 m. */
const [LEFT, RIGHT, LEVEL] = [0.4, 0.58, 0.3];

async function dragFrom(
  page: Page,
  hasTouch: boolean,
  from: [number, number],
  to: [number, number],
) {
  const drag = await startDrag(page, hasTouch, ...from);
  await drag.to(...to);
  await drag.lift();
}

test.beforeEach(async ({ page, hasTouch }) => {
  await page.goto('./');
  await press(page, 'Shape');
  await shape(page).selectOption('octagon');
  await expect(page.locator('.hint')).toHaveText(/^Drag from end to end/);
  await dragFrom(page, hasTouch, [LEFT, LEVEL], [RIGHT, LEVEL]);
  await expect(width(page)).toHaveText(/^Width [56]/);
  await expect(cost(page)).not.toHaveText('Cost $0');
});

test('a drag places a shape that can change into another, and be road', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Road' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Height profile' })).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Curve' })).toBeHidden();
  await expect(shape(page)).toHaveValue('octagon');
  const before = (await cost(page).textContent()) ?? '';
  await shape(page).selectOption('triangle');
  await expect(cost(page)).not.toHaveText(before);
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(before);
  await expect(shape(page)).toHaveValue('octagon');
});

test('it is moved by its middle, and scaled by an end', async ({ page, hasTouch }) => {
  const before = (await width(page).textContent()) ?? '';
  const price = (await cost(page).textContent()) ?? '';
  await dragFrom(page, hasTouch, [(LEFT + RIGHT) / 2, LEVEL], [(LEFT + RIGHT) / 2 + 0.2, LEVEL]);
  await expect(width(page)).toHaveText(before);
  await expect(cost(page)).toHaveText(price);
  // Its end is where it was taken to, so that this makes it half as long.
  await dragFrom(page, hasTouch, [RIGHT + 0.2, LEVEL], [(LEFT + RIGHT) / 2 + 0.2, LEVEL]);
  await expect(width(page)).toHaveText(/^Width (2|3)/);
  await expect(cost(page)).not.toHaveText(price);
});
