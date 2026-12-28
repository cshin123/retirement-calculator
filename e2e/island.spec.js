import { expect, test } from './fixtures.js';

test('the island draws, and gives the same age as the calculator', async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    localStorage.setItem('retnum1-tips-seen', '1');
    localStorage.setItem('island-entered', '1');
  });
  await page.goto('');
  const [age] = (await page.locator('#answer').textContent()).match(/\d+/);

  await page.goto('3d/');
  await expect(page.locator('#retire-out')).toHaveText(age, { timeout: 60_000 });
  await expect(page.locator('canvas').first()).toBeVisible();

  const spend = page.locator('#spend-slider');
  await spend.press('End');
  await expect(page.locator('#spend-out')).toHaveText('$15,000');
  await page.locator('[data-dial=spend][data-by="100"]').click();
  await expect(page.locator('#spend-out')).toHaveText('$15,000');
  await expect(spend).toHaveAttribute('max', '15000');
});
