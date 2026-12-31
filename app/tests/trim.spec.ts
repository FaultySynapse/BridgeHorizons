import { expect, type Page, test } from '@playwright/test';
import { choices, drawStrongBridge, press, settledCost, startDrag, toggleTool } from './drawing';

const hint = (page: Page) => page.locator('.hint');
const cost = (page: Page) => page.getByText(/^Cost /);

/** Where a place in metres is, as fractions of the view. About 35 m fit across it. */
function fromMetres(page: Page, x: number, y: number): [number, number] {
  const { width, height } = page.viewportSize() ?? { width: 1, height: 1 };
  return [0.5 + x / 35, 0.5 - (y * width) / 35 / height];
}

test('a corner of an arch below the bridge stays cut off when the other end moves', async ({
  page,
  hasTouch,
}) => {
  const station = (x: number, y: number) => ({ position: { x, y }, height: 1 });
  const beam = [station(-14, 0), station(14, 0)];
  const arch = [station(-8, -3), station(0, 4), station(8, -3)];
  const members = [
    { material: 'steel', curve: 'straight', stations: beam },
    { material: 'steel', curve: 'smooth', stations: arch },
  ];
  await page.addInitScript(
    (text) => window.localStorage.setItem('bridge-horizons.design.1.first-crossing', text),
    JSON.stringify({ members, joints: [] }),
  );
  await page.goto('./');
  const dollars = async () => Number((await settledCost(page)).replace(/\D/g, ''));
  const whole = await dollars();
  await toggleTool(page, 'Trim');
  await expect(hint(page)).toHaveText(/Press a part/);
  await pressAt(page, hasTouch, ...fromMetres(page, -7.9, -2.7));
  await expect.poll(dollars).toBeLessThan(whole);
  const one = await dollars();
  await pressAt(page, hasTouch, ...fromMetres(page, 7.9, -2.7));
  await expect.poll(dollars).toBeLessThan(one);
  const both = await dollars();

  // The left end moves up out of the beam.
  await toggleTool(page, 'Trim');
  await pressAt(page, hasTouch, ...fromMetres(page, 0, 4));
  await expect(page.getByRole('button', { name: 'Delete member', exact: true })).toBeVisible();
  const drag = await startDrag(page, hasTouch, ...fromMetres(page, -8, -3));
  await drag.to(...fromMetres(page, -8, 0.5));
  await drag.lift();
  await expect(page.locator('.member output.heights')).toHaveText('Height 1 m');
  await expect.poll(dollars).not.toBe(both);
  await press(page, 'Done');
  const moved = await dollars();
  await toggleTool(page, 'Trim');
  await expect(hint(page)).toHaveText(/Press a part/);
  // It was still cut off, so a press brings it back.
  await pressAt(page, hasTouch, ...fromMetres(page, 7.9, -2.7));
  await expect.poll(dollars).toBeGreaterThan(moved);
});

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
