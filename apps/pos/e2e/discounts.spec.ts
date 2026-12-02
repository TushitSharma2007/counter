import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('a cashier gives 20% off with a manager’s PIN, with a note and a table, and it prints', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'tablet', 'one run: the counter tablet');

  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  const bill = page.getByRole('complementary', { name: 'Bill' });

  // 2 × Masala Chai (₹49) + Veg Puff (₹39) = ₹137, dine-in at table 4.
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await page.getByRole('button', { name: /^Veg Puff,/ }).click();
  await bill.getByRole('radio', { name: 'Dine-in' }).click();
  await bill.getByPlaceholder('e.g. 4').fill('4');

  // A note on the chai.
  await bill.getByRole('button', { name: 'Options for Masala Chai' }).click();
  const options = page.getByRole('dialog', { name: 'Masala Chai × 2' });
  await options.getByRole('button', { name: 'Less sugar' }).click();
  await options.getByRole('button', { name: 'Done' }).click();
  await expect(bill).toContainText('Note: Less sugar');

  // 20% off the bill, for staff.
  await bill.getByRole('button', { name: 'Discount' }).click();
  const discount = page.getByRole('dialog', { name: 'Discount on the bill' });
  await discount.getByRole('button', { name: '20%' }).click();
  await discount.getByRole('button', { name: 'Staff' }).click();
  await page.screenshot({ path: shot('discount', info.project.name) });
  await discount.getByRole('button', { name: 'Take ₹27.40 off' }).click();
  await expect(bill).toContainText('Discount (Staff)');

  // More than a cashier's 10%: Rohan approves with his PIN, then payment opens.
  await bill.getByRole('button', { name: 'Pay ₹110' }).click();
  const approve = page.getByRole('dialog', { name: 'A manager needs to approve this discount' });
  await expect(approve).toBeVisible();
  await approve.getByRole('button', { name: /Rohan Mehta/ }).click();
  await page.keyboard.type('2580');
  const pay = page.getByRole('dialog', { name: 'Take payment' });
  await expect(pay).toBeVisible();
  await pay.getByRole('button', { name: 'Bill paid' }).click();

  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid).toContainText('Table 4');
  await expect(paid).toContainText('Note: Less sugar');
  await expect(paid).toContainText('Discount (Staff)');
  await expect(paid).toContainText('₹110');
  await page.screenshot({ path: shot('discount-paid', info.project.name) });
  const number = /ARC-T\d+\/\d{4}\/\d{6}/.exec((await paid.textContent()) ?? '')?.[0] ?? '';
  await paid.getByRole('button', { name: 'New bill' }).click();
  await expect(page.getByRole('status').first()).toHaveText('Live', { timeout: 15_000 });

  // The owner's Bills page has the same bill, discount and all.
  const laptopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const laptop = await laptopContext.newPage();
  await ownerSignIn(laptop);
  await laptop.getByRole('link', { name: /^Bills/ }).click();
  await laptop.getByRole('button', { name: new RegExp(number.replace(/\//g, '\\/')) }).click();
  const receipt = laptop.getByRole('article', { name: `Receipt ${number}` });
  await expect(receipt).toContainText('Discount (Staff)');
  await expect(receipt).toContainText('Table 4');
  await laptopContext.close();
});
