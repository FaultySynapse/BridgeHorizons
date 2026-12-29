import type { Page } from '@playwright/test';

/** Presses the button with exactly this name. */
export const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

/** Draws a level member between two places, given as fractions of the view, and lets go of it. */
export async function draw(page: Page, from: number, to: number, y: number): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await press(page, 'Draw');
  for (const x of [from, to]) await page.mouse.click(x * width, y * height);
  await press(page, 'Done');
}

/** A concrete beam across the gap, which its own weight bends more than concrete can take. */
export const drawBridge = (page: Page) => draw(page, 0.07, 0.93, 0.5);

/** A steel beam across the gap, which carries the truck. */
export async function drawStrongBridge(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Material' }).selectOption('steel');
  await drawBridge(page);
}
