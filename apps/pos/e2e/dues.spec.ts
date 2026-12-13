import { expect, test } from '@playwright/test';
import { pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('an advance order, a bill on due, the due paid back, and a payment corrected', async ({
  page,
}, info) => {
  const project = info.project.name;
  test.skip(project === 'phone', 'Counter screens are tablet/PC screens');
  // A number nobody else used, so earlier runs' dues never get in the way.
  const phone = `98${String(Date.now()).slice(-8)}`;
  const add = (item: string) => page.getByRole('button', { name: new RegExp(`^${item},`) }).click();
  const bill = page.getByRole('complementary', { name: 'Bill' });

  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  // An order for tomorrow: two puffs, ₹50 taken now.
  await add('Veg Puff');
  await add('Veg Puff');
  await bill.getByRole('button', { name: 'Advance order' }).click();
  const advance = page.getByRole('dialog', { name: 'Advance order' });
  await advance.getByLabel('Customer phone').fill(phone);
  await advance.getByLabel('Name').fill('Ravi Verma');
  await advance.getByLabel('Note for the order').fill('Pack in a box');
  await advance.getByLabel('Advance taken').fill('50');
  await page.screenshot({ path: shot('advance-order', project) });
  await advance.getByRole('button', { name: 'Take ₹50 and save' }).click();
  await expect(page.getByText('Advance order saved', { exact: true })).toBeVisible();
  await expect(bill.getByText('No items yet')).toBeVisible();

  // It waits on the Kitchen board; on the day it's picked up and the advance pays first.
  await page.getByRole('button', { name: 'Kitchen', exact: true }).click();
  const running = page.getByRole('dialog', { name: 'Kitchen' });
  await running.getByRole('radio', { name: /^Advance/ }).click();
  await page.screenshot({ path: shot('kitchen-board-advance', project) });
  const order = running.getByRole('region', { name: 'Advance orders' }).getByRole('button', {
    name: /Ravi Verma/,
  });
  await expect(order).toContainText('₹50 advance paid');
  await order.click();
  await expect(bill.getByText(/Collect .* · ₹50 advance paid · Pack in a box/)).toBeVisible();
  await bill.getByRole('button', { name: 'Pay ₹78' }).click();
  const pay = page.getByRole('dialog', { name: 'Take payment' });
  await expect(pay.getByText('Advance paid')).toBeVisible();
  await expect(pay.getByText('Left to pay')).toBeVisible();
  await pay.getByRole('button', { name: 'Bill paid' }).click();
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid).toContainText('Advance');
  await paid.getByRole('button', { name: 'New bill' }).click();

  // A bill on due: the customer is asked for at payment.
  await add('Veg Puff');
  await bill.getByRole('button', { name: 'Pay ₹39' }).click();
  await pay.getByRole('radio', { name: 'On due' }).click();
  await expect(pay.getByRole('button', { name: 'Bill on due' })).toBeDisabled();
  await pay.getByLabel('Customer phone').fill(phone);
  await pay.getByLabel('Name').fill('Ravi Verma');
  await page.screenshot({ path: shot('pay-on-due', project) });
  await pay.getByRole('button', { name: 'Bill on due' }).click();
  await expect(paid).toContainText('Not paid yet: on due');
  await paid.getByRole('button', { name: 'New bill' }).click();

  // The due, paid back at the counter once the bill has synced.
  await page.getByRole('button', { name: 'Customer dues' }).click();
  const dues = page.getByRole('dialog', { name: 'Customer dues' });
  await dues.getByLabel('Customer phone').fill(phone);
  await expect(async () => {
    await dues.getByLabel('Customer phone').fill('');
    await dues.getByLabel('Customer phone').fill(phone);
    await expect(dues.getByText('Still owes')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(dues).toContainText('Ravi Verma');
  await page.screenshot({ path: shot('dues-sheet', project) });
  await dues.getByRole('button', { name: 'Take ₹39' }).click();
  await expect(page.getByText('₹39 due received', { exact: true })).toBeVisible();
  await dues.getByRole('button', { name: 'Close', exact: true }).click();

  // The drawer counts the ₹50 advance and the ₹39 due, both in cash.
  await page.getByRole('button', { name: 'Cash drawer' }).click();
  const drawer = page.getByRole('dialog', { name: 'Cash drawer' });
  await expect(drawer.getByText('Dues and advances')).toBeVisible();
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();

  // The first bill was paid by UPI, not cash: a manager corrects it.
  await page.getByRole('button', { name: /Bills/ }).click();
  const bills = page.getByRole('dialog', { name: 'Bills on this device' });
  await bills
    .getByRole('button', { name: /1 × Veg Puff/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Change payment' }).click();
  const change = page.getByRole('dialog', { name: /Change payment on/ });
  await change.getByRole('radio', { name: 'UPI' }).click();
  await change.getByRole('button', { name: 'Due paid now' }).click();
  await change.getByRole('button', { name: /Rohan Mehta/ }).click();
  await page.keyboard.type('2580');
  await expect(page.getByText('Payment changed', { exact: true })).toBeVisible();
  await expect(page.getByText('Paid by UPI')).toBeVisible();
});
