import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed. Locally Google isn't connected (that happens in
// Counter HQ), so the owner sees that the sheets aren't switched on yet.

test('the owner opens Google Sheets', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet', 'The owner looks at this from a phone or a laptop');
  await ownerSignIn(page);
  await page.getByRole('button', { name: /^Google Sheets/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Google Sheets' });
  await expect(
    sheet.getByText('Google Sheets isn’t switched on yet.', { exact: false }),
  ).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Update now' })).toHaveCount(0);
  await page.screenshot({ path: shot('google-sheets-off', info.project.name), fullPage: true });
});
