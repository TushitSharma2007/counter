import { expect, test } from '@playwright/test';
import { pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('a counter sends KOTs, changes one, the kitchen sees it live, and the bill closes it', async ({
  page,
  browser,
}, info) => {
  const project = info.project.name;
  test.skip(project === 'phone', 'Counter and kitchen screens are tablet/PC screens');
  // A table nobody else used, so earlier runs' tickets never get in the way.
  const table = `4${String(Date.now()).slice(-3)}`;
  const add = (item: string) => page.getByRole('button', { name: new RegExp(`^${item},`) }).click();

  // The counter: a dine-in order sent to the kitchen, then parked under Running.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  const bill = page.getByRole('complementary', { name: 'Bill' });
  await bill.getByRole('radio', { name: 'Dine-in' }).click();
  await bill.getByPlaceholder('e.g. 4').fill(table);
  await add('Veg Puff');
  await add('Veg Puff');
  await add('Masala Chai');
  await bill.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText('KOT 1 sent', { exact: true })).toBeVisible();
  await expect(bill.getByText('No items yet')).toBeVisible();

  // Back on screen from Running: what was sent can't just be tapped off.
  await page.getByRole('button', { name: 'Running orders' }).click();
  const runningSheet = page.getByRole('dialog', { name: 'Running orders' });
  await runningSheet.getByRole('button', { name: new RegExp(`Table ${table}`) }).click();
  await expect(bill.getByRole('heading', { name: `Table ${table} · KOT 1` })).toBeVisible();
  await expect(bill.getByText('2 sent')).toBeVisible();
  await add('Veg Puff');
  await expect(bill.getByText('· 1 new')).toBeVisible();
  await bill.getByRole('button', { name: 'Take Masala Chai off the kitchen ticket' }).click();
  const takeOff = page.getByRole('dialog', { name: 'Take Masala Chai off the kitchen ticket?' });
  await takeOff.getByRole('button', { name: 'Customer changed mind' }).click();
  await takeOff.getByRole('button', { name: 'Take off 1' }).click();
  await expect(bill.getByText('Masala Chai')).toBeHidden();
  await page.screenshot({ path: shot('kot-running-bill', project) });
  await bill.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText('KOT 2 sent', { exact: true })).toBeVisible();

  // The kitchen: its own tablet, its own screen after the PIN.
  const kitchenContext = await browser.newContext({ viewport: page.viewportSize() });
  const kitchen = await kitchenContext.newPage();
  await registerTablet(kitchen);
  await pinIn(kitchen, 'Deepak Yadav', '4826');
  await expect(kitchen).toHaveURL(/\/kitchen$/);
  await expect(kitchen.getByRole('button', { name: 'Billing' })).toHaveCount(0);
  const first = kitchen.getByRole('listitem', { name: `KOT 1, Table ${table}` });
  const second = kitchen.getByRole('listitem', { name: `KOT 2, Table ${table}` });
  await expect(first).toContainText('Taken off: 1 × Masala Chai (Customer changed mind)');
  await expect(first).toContainText('2 × Veg Puff');
  await expect(second).toContainText('1 × Veg Puff');
  await kitchen.screenshot({ path: shot('kot-kitchen', project) });
  await second.getByRole('button', { name: 'Start preparing' }).click();
  await second.getByRole('button', { name: 'Mark ready' }).click();
  await expect(second).toBeHidden(); // moved to the Ready tab
  await kitchen.getByRole('radio', { name: /^Ready/ }).click();
  await expect(second).toContainText('Ready');

  // The counter picks the order up again and is paid: three puffs.
  await page.getByRole('button', { name: 'Running orders' }).click();
  await runningSheet.getByRole('button', { name: new RegExp(`Table ${table}`) }).click();
  await bill.getByRole('button', { name: 'Pay ₹117' }).click();
  const pay = page.getByRole('dialog', { name: 'Take payment' });
  await pay.getByRole('button', { name: '₹500' }).click();
  await pay.getByRole('button', { name: 'Bill paid' }).click();
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid).toContainText(/ARC-T\d+\/\d{4}\/000001/);
  await paid.getByRole('button', { name: 'New bill' }).click();
  await page.getByRole('button', { name: 'Running orders' }).click();
  await expect(
    runningSheet.getByRole('button', { name: new RegExp(`Table ${table}`) }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The kitchen sees it's paid, and hands it over.
  await expect(second).toContainText(/Paid · ARC-T\d+/, { timeout: 15_000 });
  await second.getByRole('button', { name: 'Served' }).click();
  await kitchen.getByRole('radio', { name: 'Done' }).click();
  await expect(second).toContainText('Done');

  // A cashier looks at the kitchen from the counter, and goes back to billing.
  await page.getByRole('button', { name: 'Kitchen live view' }).click();
  await expect(page).toHaveURL(/\/kitchen$/);
  await page.getByRole('button', { name: 'Billing' }).click();
  await expect(page).toHaveURL(/\/counter$/);
  await kitchenContext.close();
});
