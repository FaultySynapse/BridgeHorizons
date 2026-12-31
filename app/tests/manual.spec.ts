import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press, toggleTool } from './drawing';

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
  // A question mark tells what a number means, and hides it again.
  const stiffness = manual(page).getByRole('button', { name: 'Stiffness' });
  const meaning = manual(page).getByText('How little it gives under a load.');
  await expect(meaning).toBeHidden();
  await stiffness.click();
  await expect(meaning).toBeVisible();
  await stiffness.click();
  await expect(meaning).toBeHidden();
  // All of them stay open, to see below that they fit.
  const questions = manual(page).getByRole('tabpanel').getByRole('button');
  await expect(questions).toHaveCount(6);
  for (const question of await questions.all()) await question.click();
  await openPage(page, 'Joints');
  await expect(questions.first()).toHaveAccessibleName('Price, Merged');
  for (const question of await questions.all()) await question.click();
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
  // Every control for the member is in the manual under the name that it shows.
  const names = await page
    .locator('.tools .member button:visible:not(.step)')
    .evaluateAll((all) => all.map((e) => e.textContent?.match(/^[A-Za-z]+/)?.[0] ?? ''));
  expect(names).toEqual(['Height', 'Arch', 'Move', 'Road', 'Delete']);
  await press(page, 'Manual');
  for (const name of [...names, 'Curve', 'Material', 'Profile'])
    await expect(manual(page).getByText(name, { exact: true })).toBeVisible();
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

test('the manual tries again after its numbers could not load', async ({ page }) => {
  const worker = /handbook-worker/;
  await page.route(worker, (route) => route.abort());
  await page.goto('./');
  await press(page, 'Manual');
  await openPage(page, 'Joints');
  await expect(manual(page)).toContainText('This page could not load');
  await page.unroute(worker);
  await press(page, 'Close');
  await press(page, 'Manual');
  await expect(manual(page).getByText('Merged', { exact: true })).toBeVisible();
});

test('the manual uses the words on the buttons for joints', async ({ page }) => {
  await page.goto('./');
  await drawStrongBridge(page);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await toggleTool(page, 'Joint');
  await page.mouse.click(0.15 * width, 0.505 * height);
  await page.getByRole('combobox', { name: 'Joint type' }).selectOption('glued');
  const words = await page
    .getByRole('button', { name: /^(Paint select|Keep the other)$/ })
    .allInnerTexts();
  expect(words).toHaveLength(2);
  await press(page, 'Manual');
  await expect(manual(page)).toContainText(`With ${words[0]?.trim()} on`);
  await openPage(page, 'Joints');
  await expect(manual(page)).toContainText(`${words[1]?.trim()} changes which one`);
});
