import { expect, type Page, test } from '@playwright/test';
import { drawStrongBridge, press } from './drawing';

const costButton = (page: Page) => page.getByRole('button', { name: /^Cost / });
const breakdown = (page: Page) => page.getByRole('region', { name: 'Cost breakdown' });
/** The first number in a text such as "$1,234 of $9,000". */
const amountIn = (text: string | null) => Number(/[\d,.]+/.exec(text ?? '')?.[0].replace(/,/g, ''));

test('pressing the cost shows amounts and rates that add up to it', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Cost $0')).toBeVisible();
  await expect(breakdown(page)).toBeHidden();
  await costButton(page).click();
  await expect(breakdown(page)).toContainText('Nothing built yet');

  // It follows the design while it is open.
  await drawStrongBridge(page);
  const rows = breakdown(page).locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText('Joints');
  await expect(rows.last()).toContainText('/m²');
  await expect(rows.first()).toContainText('/m³');
  // The last answers may still be on their way.
  await expect(async () => {
    const cost = amountIn(await costButton(page).textContent());
    const totals = [];
    for (const row of await rows.all()) {
      const [amount = 0, rate = 0, total = 0] = (await row.locator('td').allTextContents()).map(
        amountIn,
      );
      // Amounts are rounded to 0.01 m² or 0.001 m³, and totals to a dollar.
      expect(Math.abs(amount * rate - total)).toBeLessThan(2);
      totals.push(total);
    }
    expect(totals.reduce((sum, total) => sum + total, 0)).toBe(cost);
    expect(amountIn(await breakdown(page).locator('tfoot td').textContent())).toBe(cost);
  }).toPass();

  await costButton(page).click();
  await expect(breakdown(page)).toBeHidden();
});

test('the cost and the goals take turns', async ({ page }) => {
  await page.goto('./');
  const goals = page.getByRole('region', { name: 'Scenario', exact: true });
  await costButton(page).click();
  await press(page, 'Scenario');
  await expect(goals).toBeVisible();
  await expect(breakdown(page)).toBeHidden();
  await expect(costButton(page)).toHaveAttribute('aria-expanded', 'false');
  await costButton(page).click();
  await expect(breakdown(page)).toBeVisible();
  await expect(goals).toBeHidden();
});
