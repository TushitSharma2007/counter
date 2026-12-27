import { expect, test } from '@playwright/test';
import { pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('a table is split by person: a bill each, one kitchen ticket', async ({ page }, info) => {
  const project = info.project.name;
  test.skip(project === 'phone', 'Counter screens are tablet/PC screens here');
  await page.addInitScript(() => {
    const w = window as unknown as { printed: string[] };
    w.printed = [];
    window.print = () => {
      w.printed.push(document.getElementById('print-root')?.innerText ?? '');
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  const printed = () => page.evaluate(() => (window as unknown as { printed: string[] }).printed);
  const add = (item: string) => page.getByRole('button', { name: new RegExp(`^${item},`) }).click();

  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  const bill = page.getByRole('complementary', { name: 'Bill' });
  await bill.getByRole('radio', { name: 'Dine-in' }).click();
  await bill.getByPlaceholder('e.g. 4').fill('Window');
  await add('Veg Puff');
  await add('Masala Chai');
  await add('Masala Chai');
  await add('Filter Coffee');

  await bill.getByRole('button', { name: 'Pay ₹216' }).click();
  await page.getByRole('button', { name: 'Split by person' }).click();
  const split = page.getByRole('dialog', { name: 'Split by person' });
  await split.getByRole('button', { name: 'One more Masala Chai for person 1' }).click();
  await split.getByRole('button', { name: 'One more Veg Puff for person 1' }).click();
  await split.getByRole('button', { name: /^Person 2/ }).click();
  await split.getByRole('button', { name: 'One more Filter Coffee for person 2' }).click();
  await split.getByRole('button', { name: 'Add person' }).click();
  await expect(split.getByRole('button', { name: '1 item left' })).toBeDisabled();
  await page.screenshot({ path: shot('split-people', project) });
  await split.getByRole('button', { name: 'Put the rest on Person 3' }).click();
  await split.getByRole('button', { name: 'Take payments' }).click();

  const pay = page.getByRole('dialog', { name: '3 bills' });
  await expect(pay.getByRole('listitem', { name: 'Person 1' })).toContainText('₹88');
  await expect(pay.getByRole('listitem', { name: 'Person 2' })).toContainText('₹79');
  await expect(pay.getByRole('listitem', { name: 'Person 3' })).toContainText('₹49');
  await pay.getByRole('listitem', { name: 'Person 2' }).getByRole('radio', { name: 'UPI', exact: true }).click();
  await expect(pay.getByRole('img', { name: /UPI QR for ₹79/ })).toBeVisible();
  await page.screenshot({ path: shot('split-pay', project) });
  await pay.getByRole('button', { name: 'All 3 paid' }).click();

  const paid = page.getByRole('dialog', { name: '3 bills paid' });
  await expect(paid).toContainText('₹216 in all');
  for (const seq of ['000001', '000002', '000003']) await expect(paid).toContainText(seq);
  await page.screenshot({ path: shot('split-paid', project) });
  await paid.getByRole('button', { name: 'Print all' }).click();
  await expect.poll(async () => (await printed()).at(-1) ?? '').toContain('000003');
  const slips = (await printed()).filter((t) => t.includes('KOT'));
  expect(slips, 'one kitchen ticket for the table').toHaveLength(1);
  await paid.getByRole('button', { name: 'New bill' }).click();

  // All three reach the server, and the drawer has the two cash ones.
  await expect(page.getByRole('status').first()).toHaveText('Live', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Bills' }).click();
  const bills = page.getByRole('dialog', { name: 'Bills on this device' });
  await expect(bills.getByText('Synced')).toHaveCount(3, { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cash drawer' }).click();
  await expect(page.getByRole('dialog')).toContainText('₹137');
});
