import { expect, type Page, test } from '@playwright/test';
import { choices, drawStrongBridge, press, toggleTool } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const cost = (page: Page) => page.getByText(/^Cost /);

async function pressAt(page: Page, hasTouch: boolean, x: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  if (hasTouch) await page.touchscreen.tap(x * width, y * height);
  else await page.mouse.click(x * width, y * height);
}

/** A post from above the bridge to below it. */
async function drawPost(page: Page, hasTouch: boolean): Promise<void> {
  await toggleTool(page, 'Build');
  await pressAt(page, hasTouch, 0.5, 0.4);
  await pressAt(page, hasTouch, 0.5, 0.62);
  await press(page, 'Done');
}

test('cuts off what sticks out below the bridge, and brings it back', async ({
  page,
  hasTouch,
}) => {
  await page.goto('./');
  await toggleTool(page, 'Trim');
  await expect(hint(page)).toHaveText(/nothing to trim yet/);
  await toggleTool(page, 'Trim');
  await drawStrongBridge(page);
  await expect(cost(page)).not.toHaveText('Cost $0');
  const bridge = await cost(page).textContent();
  await drawPost(page, hasTouch);
  await expect(cost(page)).not.toHaveText(bridge ?? '');
  const whole = await cost(page).textContent();

  await toggleTool(page, 'Trim');
  await expect(hint(page)).toHaveText(/Press a part/);
  await pressAt(page, hasTouch, 0.5, 0.6);
  await expect(cost(page)).not.toHaveText(whole ?? '');
  const trimmed = await cost(page).textContent();

  // It stays cut away without the tool, and is still there to bring back later.
  await toggleTool(page, 'Trim');
  await expect(hint(page)).not.toHaveText(/Press a part/);
  await page.reload();
  await expect(cost(page)).toHaveText(trimmed ?? '');
  await toggleTool(page, 'Trim');
  await expect(hint(page)).toHaveText(/Press a part/);
  await pressAt(page, hasTouch, 0.5, 0.6);
  await expect(cost(page)).toHaveText(whole ?? '');
  await press(page, 'Undo');
  await expect(cost(page)).toHaveText(trimmed ?? '');
});

test('where members overlap, a list trims each of them', async ({ page, hasTouch }) => {
  await page.goto('./');
  await drawStrongBridge(page);
  await drawPost(page, hasTouch);
  await toggleTool(page, 'Trim');
  await expect(hint(page)).toHaveText(/Press a part/);
  await pressAt(page, hasTouch, 0.5, 0.5);
  await expect(hint(page)).toHaveText(/^Pick each part/);
  const rows = choices(page).getByRole('button');
  await expect(rows).toHaveText([/^Steel member 2.*Whole/, /^Steel member 1.*Whole/]);
  for (const index of [0, 1]) {
    await rows.nth(index).click();
    await expect(rows.nth(index)).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(rows).toHaveText([/Cut away/, /Cut away/]);
  await rows.nth(0).click();
  await expect(rows).toHaveText([/Whole/, /Cut away/]);
  await toggleTool(page, 'Trim');
  await expect(choices(page)).toBeHidden();
});
