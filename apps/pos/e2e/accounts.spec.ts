import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('the owner types the month’s bank balance and a fixed asset for the CA', async ({
  page,
}, info) => {
  const project = info.project.name;
  const asset = `Grinder ${String(Date.now()).slice(-5)}`;
  await ownerSignIn(page);
  await page.getByRole('button', { name: /^Accounts for the CA/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Accounts for the CA' });
  await sheet.getByLabel('Outlet', { exact: true }).selectOption({ label: 'Arera Colony' });

  // Last month: ₹50,000 in the bank and ₹8,50,000 capital.
  const month = sheet.getByLabel('Month', { exact: true });
  const months = await month.locator('option').allTextContents();
  await month.selectOption({ label: months[1] ?? '' });
  const form = sheet.getByRole('region', { name: `Figures for ${months[1] ?? ''}` });
  await form.getByLabel('Bank balance at month end').fill('50000');
  await form.getByLabel('Capital put in (total so far)').fill('850000');
  await form.getByRole('button', { name: `Save ${months[1] ?? ''}` }).click();
  await expect(page.getByText('Accounts saved', { exact: true })).toBeVisible();

  // This month carries them, until something new is typed.
  await month.selectOption({ label: months[0] ?? '' });
  const now = sheet.getByRole('region', { name: `Figures for ${months[0] ?? ''}` });
  await expect(now).toContainText(`Blank keeps ₹50,000 from ${months[1] ?? ''}`);
  await expect(now).toContainText('Blank keeps ₹8,50,000');

  // A fixed asset, then gone.
  const assets = sheet.getByRole('region', { name: 'Fixed assets' });
  await assets.getByLabel('Asset').fill(asset);
  await assets.getByLabel('Cost').fill('45000');
  await assets.getByRole('button', { name: 'Add asset' }).click();
  const row = assets.getByRole('listitem').filter({ hasText: asset });
  await expect(row).toContainText('₹45,000');
  await page.screenshot({ path: shot('accounts', project), fullPage: true });
  await row.getByRole('button', { name: 'Sold or gone' }).click();
  await expect(row).toContainText('gone');
});
