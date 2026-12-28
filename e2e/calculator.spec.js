import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures.js';

test.beforeEach(async ({ page }) => {
  // The tips open by themselves on a first visit.
  await page.addInitScript(() => localStorage.setItem('retnum1-tips-seen', '1'));
  await page.goto('');
});

test('answers with an age, and changes it with the numbers', async ({ page }) => {
  const answer = page.locator('#answer');
  await expect(answer).toHaveText(/^At \d{2}$/);
  const before = await answer.textContent();
  await page.locator('#spend').fill('9000');
  await expect(answer).not.toHaveText(before);
});

test('the spending slider ends in the same place every time', async ({ page }) => {
  const slider = page.locator('#spend-slider');
  await slider.press('End');
  await expect(page.locator('#spend')).toHaveValue(/^15,?000$/);
  // The slider only gets a new end once something else has focus and the page updates.
  await page.locator('#age').fill('46');
  await page.locator('#age').blur();
  await expect(slider).toHaveAttribute('max', '15000');
  await slider.press('End');
  await expect(page.locator('#spend-slider-value')).toHaveText('$15,000');
});

test('keeps what was typed after a reload', async ({ page }) => {
  await page.locator('#spend').fill('4321');
  await page.locator('#spend').blur();
  await page.reload();
  await expect(page.locator('#spend')).toHaveValue(/4,?321/);
});

test('never sends what was typed anywhere', async ({ page, requests }) => {
  const typed = '4321';
  await page.locator('#spend').fill(typed);
  await page.locator('#spend').blur();
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(requests.length).toBeGreaterThan(5);
  for (const request of requests) {
    expect(request.method()).toBe('GET');
    expect(request.url()).not.toContain(typed);
    expect(await request.headerValue('cookie')).toBeNull();
  }
});

test('has no serious accessibility problems', async ({ page }) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = violations.filter(({ impact }) => ['serious', 'critical'].includes(impact));
  expect(serious.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.target)}`)).toEqual([]);
});

test('fits the screen without scrolling sideways', async ({ page }) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
