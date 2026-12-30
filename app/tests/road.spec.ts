import { expect, type Page, test } from '@playwright/test';
import { draw, drawStrongBridge, press } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const road = (page: Page) => page.getByRole('button', { name: 'Road', exact: true });
const cost = (page: Page) => page.getByText(/^Cost /);

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await drawStrongBridge(page);
  await expect(cost(page)).not.toHaveText('Cost $0');
});

/** Lets go of the selected member. */
async function deselect(page: Page) {
  await page.keyboard.press('Escape');
  await expect(road(page)).toBeHidden();
}

test('says that the game picked the road until the player marks one', async ({ page }) => {
  await expect(road(page)).toHaveAttribute('aria-pressed', 'false');
  await deselect(page);
  await expect(hint(page)).toHaveText(/the game picked one/);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(0.5 * width, 0.505 * height);
  await road(page).click();
  await expect(road(page)).toHaveAttribute('aria-pressed', 'true');
  await deselect(page);
  await expect(hint(page)).toBeHidden();
  await press(page, 'Undo');
  await expect(road(page)).toHaveAttribute('aria-pressed', 'false');
});

test('a truck does not drive on what is not marked', async ({ page }) => {
  // A beam high above the bridge, which is the only road.
  await deselect(page);
  await draw(page, 0.3, 0.7, 0.35);
  await road(page).click();
  await press(page, 'Test');
  await expect(page.getByRole('slider', { name: 'Time' })).toBeVisible();
  await press(page, 'Goals');
  await expect(page.getByText(/fell/i).first()).toBeVisible({ timeout: 30_000 });
});
