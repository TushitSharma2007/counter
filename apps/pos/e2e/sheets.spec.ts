import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed. Locally there is no Google service account, so the
// sheet can be linked but not filled; the screen says so.

test('the owner links a Google Sheet, swaps it and stops it', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'One café link: one project changes it');
  const id = `1Demo${String(Date.now())}SheetIdForCounterTests`;

  await ownerSignIn(page);
  await page.getByRole('button', { name: /^Google Sheet/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Google Sheet' });
  await expect(
    sheet.getByText('Google Sheets isn’t switched on yet.', { exact: false }),
  ).toBeVisible();

  // An earlier run may have left a link: start from none.
  const stop = sheet.getByRole('button', { name: 'Stop updating' });
  if (await stop.isVisible().catch(() => false)) await stop.click();

  await sheet.getByLabel('Sheet link').fill('https://example.com/not-a-sheet');
  await sheet.getByRole('button', { name: 'Link this sheet' }).click();
  await expect(sheet.getByText('Paste the link of the Google Sheet')).toBeVisible();

  await sheet
    .getByLabel('Sheet link')
    .fill(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`);
  await sheet.getByRole('button', { name: 'Link this sheet' }).click();
  await expect(page.getByText('Sheet linked', { exact: true }).first()).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Open the sheet' })).toHaveAttribute(
    'href',
    `https://docs.google.com/spreadsheets/d/${id}/edit`,
  );
  await expect(sheet.getByRole('status')).toHaveText(
    'First update within the hour, or tap Update now',
  );
  // Nothing to update with until the service account is set up.
  await expect(sheet.getByRole('button', { name: 'Update now' })).toBeDisabled();
  await page.screenshot({ path: shot('google-sheet', info.project.name), fullPage: true });

  await sheet.getByRole('button', { name: 'Use another sheet' }).click();
  await sheet.getByLabel('Sheet link').fill(`${id}x`);
  await sheet.getByRole('button', { name: 'Link this sheet' }).click();
  await expect(sheet.getByRole('link', { name: 'Open the sheet' })).toHaveAttribute(
    'href',
    `https://docs.google.com/spreadsheets/d/${id}x/edit`,
  );

  await sheet.getByRole('button', { name: 'Stop updating' }).click();
  await expect(sheet.getByLabel('Sheet link')).toBeVisible();
});
