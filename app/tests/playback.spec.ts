import { expect, type Page, test } from '@playwright/test';

const playback = (page: Page) => page.getByRole('region', { name: 'Playback' });
const press = (page: Page, name: string) =>
  playback(page).getByRole('button', { name, exact: true }).click();
const timeline = (page: Page) => playback(page).getByRole('slider', { name: 'Time' });
const time = async (page: Page) => Number(await timeline(page).inputValue());
const picture = (page: Page) => page.locator('#viewport').screenshot();

test('offers no playback when there is no test', async ({ page }) => {
  await page.goto('./?sample=stress');
  await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  await expect(playback(page)).toBeHidden();
});

test.describe('with the sample', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('./?sample=test');
    await expect(page.getByText(/^Cost \$[1-9]/)).toBeVisible();
  });

  test('plays by itself, then pauses, reverses and slows down', async ({ page }) => {
    await expect.poll(() => time(page)).toBeGreaterThan(0.2);
    await press(page, 'Pause');
    const paused = await time(page);
    await page.waitForTimeout(200);
    expect(await time(page)).toBe(paused);

    await timeline(page).fill('4');
    await playback(page).getByRole('combobox', { name: 'Speed' }).selectOption('1/10×');
    await press(page, 'Reverse');
    await expect.poll(() => time(page)).toBeLessThan(4);
    await press(page, 'Pause');
    // At full speed, a slow machine could have gone all the way back by now.
    expect(await time(page)).toBeGreaterThan(2);
  });

  test('shows the same moment again after going past the break and back', async ({ page }) => {
    await timeline(page).fill('2');
    const whole = await picture(page);
    await timeline(page).fill('4');
    expect((await picture(page)).equals(whole)).toBe(false);
    await timeline(page).fill('2');
    expect((await picture(page)).equals(whole)).toBe(true);
  });

  test('switches layers while paused', async ({ page }) => {
    await timeline(page).fill('2');
    const layers = page.getByRole('region', { name: 'Layers' });
    const before = await picture(page);
    await layers.getByRole('button', { name: 'Movement' }).click();
    await expect(layers).toContainText(/enlarged \d+×/, { useInnerText: true });
    expect((await picture(page)).equals(before)).toBe(false);
    await timeline(page).fill('4');
    await expect(layers).toContainText('real size', { useInnerText: true });
    expect(await time(page)).toBe(4);
  });

  test('plays and pauses with the space bar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Phones have no space bar.');
    await expect(playback(page).getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(playback(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(playback(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  });
});
