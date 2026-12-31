import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press } from './drawing';

const manual = (page: Page) => page.getByRole('dialog', { name: 'Manual' });
const openPage = (page: Page, name: string) => manual(page).getByRole('tab', { name }).click();
const SIZES = [
  [320, 460],
  [390, 664],
  [568, 320],
  [844, 390],
  [1280, 720],
] as const;

test('the manual explains every tool, material and joint, and fits any screen', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  const tools = await page.locator('.toolbar.tools button:visible:not(.icon-only)').allInnerTexts();
  expect(tools).toHaveLength(7);
  await press(page, 'Manual');
  for (const tool of tools)
    await expect(manual(page).getByText(tool.trim(), { exact: true })).toBeVisible();

  await openPage(page, 'Materials');
  // From the core.
  await expect(manual(page).getByRole('row', { name: /^Price/ })).toHaveText(
    /1,000.*100.*200.*600/,
  );
  await openPage(page, 'Joints');
  for (const joint of ['Merged', 'Bolted', 'Glued', 'Sliding', 'No interaction'])
    await expect(manual(page).getByText(joint, { exact: true })).toBeVisible();

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const name of ['Tools', 'Materials', 'Joints']) {
      await openPage(page, name);
      const at = `${name}, ${width}×${height}`;
      const { hidden, room } = await manual(page)
        .getByRole('tabpanel')
        .evaluate((e) => ({ hidden: e.scrollWidth - e.clientWidth, room: e.clientHeight }));
      expect.soft(hidden, at).toBeLessThanOrEqual(0);
      expect.soft(room, at).toBeGreaterThan(200);
    }
  }
  await press(page, 'Close');
  await expect(manual(page)).toBeHidden();
  // It opens where it was left, also in Test.
  await press(page, 'Test');
  await press(page, 'Manual');
  await expect(manual(page).getByRole('tab', { name: 'Joints' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('keys that change the bridge do nothing behind the manual', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await drawStrongBridge(page);
  const cost = page.getByText(/^Cost \$[1-9]/);
  await expect(cost).toBeVisible();
  const before = await cost.textContent();
  await press(page, 'Manual');
  await page.keyboard.press('ArrowRight');
  await expect(manual(page).getByRole('tab', { name: 'Materials' })).toBeFocused();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(manual(page)).toBeHidden();
  // Escape only closed the manual, so the member is still selected.
  await expect(page.getByRole('button', { name: 'Delete member' })).toBeVisible();
  await expect(cost).toHaveText(before ?? '');
});
