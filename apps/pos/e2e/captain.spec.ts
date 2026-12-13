import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('a captain takes an order on a phone, it prints at the counter, and the counter bills it', async ({
  page,
  browser,
}, info) => {
  const project = info.project.name;
  test.skip(project !== 'phone', 'one run: a phone and a counter tablet');
  test.slow();
  const run = String(Date.now()).slice(-5);
  const captain = `Meena ${run}`;
  const table = `W${run}`;

  // The owner adds a captain, and a table.
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('button', { name: /^Tables/ }).click();
  const setup = owner.getByRole('dialog', { name: 'Tables' });
  await setup.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  await setup.getByLabel('Tables to add').fill(table);
  await setup.getByRole('button', { name: 'Add 1 table' }).click();
  await expect(setup.getByText(`Table ${table}`)).toBeVisible();
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: /Staff & devices/ }).click();
  await owner.getByRole('button', { name: 'Add staff' }).click();
  const editor = owner.getByRole('dialog', { name: 'Add staff' });
  await editor.getByLabel('Name').fill(captain);
  await editor.getByRole('radio', { name: 'Captain' }).click();
  await editor.getByRole('checkbox', { name: /Arera Colony/ }).check();
  await editor.getByLabel('PIN').fill('7391');
  await owner.screenshot({ path: shot('captain-staff', project) });
  await editor.getByRole('button', { name: 'Add staff' }).click();
  await expect(owner.getByText('Staff added', { exact: true })).toBeVisible();

  // The counter, with the printer: it prints what other devices send.
  const counterContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const counter = await counterContext.newPage();
  await counter.addInitScript(() => {
    const w = window as unknown as { printed: string[] };
    w.printed = [];
    window.print = () => {
      w.printed.push(document.getElementById('print-root')?.innerText ?? '');
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  const printed = () =>
    counter.evaluate(() => (window as unknown as { printed: string[] }).printed.join('\n'));
  await registerTablet(counter);
  await pinIn(counter, 'Priya Sharma', '1357');
  await startDay(counter);
  await counter.getByRole('button', { name: 'Kitchen', exact: true }).click();
  await counter.getByRole('switch', { name: 'Print KOTs from other devices here' }).click();
  await counter.keyboard.press('Escape');

  // The captain's phone opens on the tables. No day to start, no money anywhere.
  await registerTablet(page);
  await pinIn(page, captain, '7391');
  const map = page.getByRole('dialog', { name: 'Tables' });
  await expect(map).toBeVisible();
  await page.screenshot({ path: shot('captain-tables', project) });
  await map.getByRole('button', { name: `Table ${table}, free` }).click();
  await page.getByPlaceholder('Search item or code').fill('veg puff');
  await page
    .getByRole('button', { name: /^Add Veg Puff|^Veg Puff,/ })
    .first()
    .click();
  await page.getByRole('button', { name: /View bill/ }).click();
  const bill = page.getByRole('complementary', { name: 'Bill' });
  await expect(bill.getByRole('button', { name: /^Pay/ })).toHaveCount(0);
  await expect(bill.getByRole('button', { name: 'Discount' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cash drawer' })).toHaveCount(0);
  await page.screenshot({ path: shot('captain-bill', project) });
  await bill.getByRole('button', { name: 'Send KOT' }).click();
  await expect(map.getByRole('button', { name: new RegExp(`^Table ${table}, ₹39`) })).toBeVisible();

  // The slip comes out at the counter, once, with the captain's name.
  await expect.poll(printed, { timeout: 20_000 }).toContain(`Table ${table}`);
  expect(await printed()).toContain(`By ${captain}`);
  expect((await printed()).split(`Table ${table}`)).toHaveLength(2);

  // The counter takes the money.
  await counter.getByRole('button', { name: 'Tables', exact: true }).click();
  await counter
    .getByRole('dialog', { name: 'Tables' })
    .getByRole('button', { name: new RegExp(`^Table ${table}, ₹39`) })
    .click();
  await counter.getByRole('button', { name: 'Pay ₹39' }).click();
  await counter.getByRole('button', { name: 'Bill paid' }).click();
  await expect(counter.getByRole('dialog', { name: 'Bill paid' })).toContainText(`Table ${table}`);

  // On the phone the table is free again.
  await expect(map.getByRole('button', { name: `Table ${table}, free` })).toBeVisible({
    timeout: 20_000,
  });

  // Tidy up: the captain is switched off and the table goes.
  await owner.getByRole('button', { name: new RegExp(captain) }).click();
  await owner.getByRole('switch', { name: 'Can sign in' }).click();
  await owner.getByRole('button', { name: 'Save' }).click();
  await owner.goto('/home');
  await owner.getByRole('button', { name: /^Tables/ }).click();
  await setup.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  await setup.getByRole('button', { name: `Remove table ${table}` }).click();
  await expect(setup.getByText(`Table ${table}`)).toBeHidden();
  await ownerContext.close();
  await counterContext.close();
});
