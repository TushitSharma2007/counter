import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

/** A shown amount in whole paise, so sums compare exactly. */
const paise = (text: string | null) =>
  Math.round(Number((text ?? '').replace(/[^\d.]/g, '')) * 100);

test('the owner adds expenses and profit and loss takes them off', async ({ page }, info) => {
  test.skip(info.project.name === 'tablet', 'back office: phone and desktop');
  const vendor = `Sanchi Dairy ${String(Date.now()).slice(-5)}`;

  await ownerSignIn(page);
  await page.getByRole('link', { name: /^Expenses & profit/ }).click();
  await expect(page).toHaveURL(/\/expenses$/);
  await page.getByRole('radio', { name: 'This month' }).click();

  const pnl = page.getByRole('region', { name: 'Profit and loss' });
  await expect(pnl).toContainText('Net sales');
  const netProfitBefore = async () => {
    const row = pnl.getByText(/^Net (profit|loss)$/).locator('xpath=ancestor::div[2]');
    const value = paise(await row.locator('span.num').textContent());
    return (await row.textContent())?.includes('Net loss') ? -value : value;
  };
  const before = await netProfitBefore();

  // ₹1,250 of milk at Arera Colony, by UPI.
  await page.getByRole('button', { name: /^Add/ }).click();
  const add = page.getByRole('dialog', { name: 'Add an expense' });
  await add.getByLabel('Amount').fill('1250');
  await add.getByLabel('For').selectOption({ label: 'Arera Colony' });
  await add.getByRole('button', { name: 'Milk & dairy' }).click();
  await add.getByRole('radio', { name: 'UPI', exact: true }).click();
  await add.getByLabel('Paid to (optional)').fill(vendor);
  await page.screenshot({ path: shot('expense-add', info.project.name) });
  await add.getByRole('button', { name: 'Add expense' }).click();
  await expect(add).toBeHidden();

  await expect.poll(netProfitBefore).toBe(before - 125_000);
  await expect(pnl).toContainText('Milk & dairy');
  await page.screenshot({ path: shot('pnl', info.project.name), fullPage: true });

  // It's listed, and can be corrected.
  await page.getByRole('tab', { name: 'Expenses' }).click();
  await page.getByRole('button', { name: new RegExp(vendor) }).click();
  const edit = page.getByRole('dialog', { name: 'Correct expense' });
  await edit.getByLabel('Amount').fill('1200');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: new RegExp(vendor) })).toContainText('₹1,200');

  // Removed: gone from the list and from profit and loss.
  await page.getByRole('button', { name: new RegExp(vendor) }).click();
  await page
    .getByRole('dialog', { name: 'Correct expense' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(page.getByRole('button', { name: new RegExp(vendor) })).toBeHidden();
  await page.getByRole('tab', { name: 'Profit & loss' }).click();
  await expect.poll(netProfitBefore).toBe(before);
});
