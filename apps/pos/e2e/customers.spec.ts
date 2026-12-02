import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('a number on a bill becomes a customer, and the counter greets them by name', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'tablet', 'one run: a tablet bills, the owner looks');
  const phone = `98${String(Date.now()).slice(-8)}`;
  const bill = page.getByRole('complementary', { name: 'Bill' });

  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await bill.getByLabel('Loyalty or customer phone number').fill(phone);
  await expect(bill).toContainText('New customer');
  await bill.getByRole('button', { name: /^Pay / }).click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await page
    .getByRole('dialog', { name: 'Bill paid' })
    .getByRole('button', { name: 'New bill' })
    .click();
  await expect(page.getByRole('status').first()).toHaveText('Live', { timeout: 15_000 });

  // The owner names them.
  const laptopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const laptop = await laptopContext.newPage();
  await ownerSignIn(laptop);
  await laptop.getByRole('link', { name: /^Customers/ }).click();
  await laptop.getByLabel('Search customers').fill(phone.slice(-6));
  const row = laptop
    .getByRole('table', { name: 'Customers' })
    .getByRole('row', { name: new RegExp(phone) });
  await expect(row).toContainText('New');
  await row.click();
  const sheet = laptop.getByRole('dialog');
  await sheet.getByLabel('Name').fill('Kabir Malhotra');
  await sheet.getByLabel('Note').fill('Less sugar, always');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('Kabir Malhotra');
  await laptop.screenshot({ path: shot('customers', 'desktop'), fullPage: true });
  await laptopContext.close();

  // Next time at the counter.
  await page.getByRole('button', { name: /^Veg Puff,/ }).click();
  await bill.getByLabel('Loyalty or customer phone number').fill(phone);
  await expect(bill).toContainText('Kabir Malhotra · 1 visit');
  await page.screenshot({ path: shot('customer-glance', info.project.name) });
});
