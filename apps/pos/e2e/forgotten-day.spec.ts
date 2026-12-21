import { expect, test } from '@playwright/test';
import { pinIn, registerTablet, startDay } from './helpers.ts';

// A drawer left open for days: the counter asks to close it, and new bills go on today.
test('a day never closed is asked about, and bills move on to today', async ({ page }, info) => {
  test.skip(info.project.name !== 'tablet', 'one run, on the counter tablet');
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  // Three days later, the same drawer still open.
  await page.clock.setSystemTime(Date.now() + 3 * 24 * 60 * 60 * 1000);
  await page.reload();
  const pin = page.getByRole('button', { name: /Priya Sharma/ });
  if (await pin.isVisible({ timeout: 3000 }).catch(() => false)) await pinIn(page, 'Priya Sharma', '1357');
  const ask = page.getByRole('dialog', { name: /is still open$/ });
  await expect(ask).toBeVisible();
  await expect(ask).toContainText('New bills go on today');
  await ask.getByRole('button', { name: 'Later' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'was never closed' })).toBeVisible();

  // Close that day now opens the close form.
  await page.getByRole('status').getByRole('button', { name: 'Close the day' }).click();
  await expect(page.getByRole('dialog', { name: 'Close the day' })).toBeVisible();
});
