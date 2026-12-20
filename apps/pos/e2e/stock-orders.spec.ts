import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('an outlet orders from the central store and from a vendor, and the stock arrives', async ({
  page,
  browser,
}, info) => {
  const project = info.project.name;
  test.skip(project !== 'desktop', 'back office: one run on a laptop');
  test.slow();
  const run = String(Date.now()).slice(-5);
  const beans = `House beans ${run}`;
  const vendor = `Roastery ${run}`;

  await ownerSignIn(page);
  await page.getByRole('link', { name: /^Inventory/ }).click();
  const outlet = page.getByRole('combobox', { name: 'Outlet' }).first();
  const tab = (name: RegExp) => page.getByRole('tab', { name }).click();

  // A material, warned about below 2 kg, and who sells it.
  await tab(/^Materials/);
  await page.getByRole('button', { name: 'Add material' }).click();
  const material = page.getByRole('dialog', { name: 'Add a material' });
  await material.getByLabel('Name').fill(beans);
  await material.getByRole('radio', { name: /Weight/ }).click();
  await material.getByLabel(/Warn when stock falls to/).fill('2');
  await material.getByRole('button', { name: 'Save' }).click();
  await expect(material).toBeHidden();
  await tab(/^Purchases/);
  await page.getByRole('region', { name: 'Vendors' }).getByRole('button', { name: 'Add' }).click();
  const newVendor = page.getByRole('dialog');
  await newVendor.getByLabel('Name').fill(vendor);
  await newVendor.getByLabel(/Phone/).fill('98260 12345');
  await newVendor.getByRole('button', { name: 'Save' }).click();
  await expect(newVendor).toBeHidden();

  // The central store (made once; it stays for later runs).
  await tab(/^Orders/);
  await expect(page.getByText(/No orders yet|^Open$|^Closed$/).first()).toBeVisible();
  const addStore = page.getByRole('button', { name: 'Add a central store' });
  if (await addStore.isVisible()) {
    await page.screenshot({ path: shot('stock-orders-empty', project) });
    await addStore.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add store' }).click();
    await expect(page.getByText('Central store added', { exact: true })).toBeVisible();
  }

  // The store orders 2 kg from the vendor. It arrives: 2 kg for 2,400.
  await outlet.selectOption({ label: 'Central store' });
  await page.getByRole('button', { name: 'Order stock' }).click();
  let dialog = page.getByRole('dialog', { name: 'Order stock for Central store' });
  await dialog.getByLabel('From').selectOption({ label: vendor });
  await expect(dialog.getByLabel(`${beans} (kg)`)).toHaveValue('2');
  for (const other of await dialog.getByRole('listitem').all()) {
    if (!(await other.innerText()).includes(beans)) await other.getByRole('textbox').fill('0');
  }
  await dialog.getByLabel(`${beans} (kg)`).fill('5');
  await page.screenshot({ path: shot('stock-order-new', project) });
  await dialog.getByRole('button', { name: 'Order 1 material' }).click();
  await expect(page.getByText(/^Order \d+ saved/)).toBeVisible();
  const fromVendor = page.getByRole('listitem').filter({ hasText: vendor }).first();
  const sent = await fromVendor.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
  expect(sent).toContain('wa.me/919826012345');
  expect(decodeURIComponent(sent ?? '')).toContain(`${beans}: 5 kg`);
  await fromVendor.getByRole('button', { name: 'It’s here' }).click();
  dialog = page.getByRole('dialog', { name: /^Order \d+ is here/ });
  await expect(dialog.getByLabel('Qty (kg)')).toHaveValue('5');
  await dialog.getByRole('button', { name: /to stock$/ }).click();
  await expect(dialog.getByText(/Enter what each one cost/)).toBeVisible();
  await dialog.getByLabel('Amount').fill('6000');
  await dialog.getByRole('button', { name: 'Add ₹6,000 to stock' }).click();
  await expect(dialog).toBeHidden();
  await expect(fromVendor.getByText('Received', { exact: true })).toBeVisible();

  // Arera Colony asks the store for what it is short of; the store sends 1.5 kg of the 2.
  await outlet.selectOption({ label: 'Arera Colony' });
  await page.getByRole('button', { name: 'Order stock' }).click();
  dialog = page.getByRole('dialog', { name: 'Order stock for Arera Colony' });
  await expect(dialog.getByLabel('From')).toHaveValue('store');
  await expect(dialog.getByLabel(`${beans} (kg)`)).toHaveValue('2');
  for (const other of await dialog.getByRole('listitem').all()) {
    if (!(await other.innerText()).includes(beans)) await other.getByRole('textbox').fill('0');
  }
  await dialog.getByRole('button', { name: 'Order 1 material' }).click();
  await expect(page.getByText(/^Order \d+ sent to Central store/)).toBeVisible();
  const asked = page.getByRole('listitem').filter({ hasText: beans }).first();
  await expect(asked).toContainText('Waiting for Central store to send it');
  await expect(asked.getByRole('button', { name: 'Send' })).toHaveCount(0);
  await outlet.selectOption({ label: 'Central store' });
  const toSend = page
    .getByRole('region', { name: 'Open orders' })
    .getByRole('listitem')
    .filter({ hasText: beans });
  await expect(toSend).toContainText('For Arera Colony');
  await page.screenshot({ path: shot('stock-orders', project) });
  await toSend.getByRole('button', { name: 'Send' }).click();
  dialog = page.getByRole('dialog', { name: /^Send order \d+ to Arera Colony/ });
  await expect(dialog).toContainText('store has 5 kg');
  await dialog.getByLabel(`${beans} (kg)`).fill('1.5');
  await page.screenshot({ path: shot('stock-order-send', project) });
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog).toBeHidden();
  const onTheWay = page.getByRole('listitem').filter({ hasText: `${beans} 1.5 kg of 2 kg` });
  await expect(onTheWay).toContainText('On the way');
  await expect(onTheWay).toContainText('Waiting for Arera Colony to accept it');

  // It left the store, and waits for the outlet.
  await tab(/^Stock/);
  const row = page
    .getByRole('table', { name: 'Stock' })
    .getByRole('row', { name: new RegExp(beans) });
  await expect(row).toContainText('3.5 kg');
  await outlet.selectOption({ label: 'Arera Colony' });
  await expect(row).not.toContainText('1.5 kg');

  // The counter at Arera Colony checks it: 1.4 kg came, so 100 g were short.
  const tabletContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tablet = await tabletContext.newPage();
  await registerTablet(tablet);
  await pinIn(tablet, 'Priya Sharma', '1357');
  await startDay(tablet);
  await tablet.getByRole('button', { name: /^Stock in, \d+ on the way/ }).click();
  const stockIn = tablet.getByRole('dialog', { name: 'Stock in' });
  const coming = stockIn.getByRole('listitem').filter({ hasText: `${beans} 1.5 kg` });
  await coming.getByRole('button', { name: 'Check and accept' }).click();
  const accept = tablet.getByRole('dialog', { name: /^Accept order \d+ from the central store/ });
  await accept.getByLabel(`${beans} came (kg)`).fill('1.4');
  await expect(accept).toContainText('100 g short');
  await tablet.screenshot({ path: shot('stock-in-accept', 'tablet') });
  await accept.getByRole('button', { name: 'Accept' }).click();
  await expect(tablet.getByText(/^Order \d+ accepted$/)).toBeVisible();
  await expect(stockIn.getByRole('listitem').filter({ hasText: beans })).toHaveCount(0);
  await tabletContext.close();

  await page.reload();
  await tab(/^Stock/);
  await outlet.selectOption({ label: 'Arera Colony' });
  await expect(row).toContainText('1.4 kg');
  await tab(/^Orders/);
  await expect(
    page.getByRole('listitem').filter({ hasText: `${beans} 1.4 kg came of 1.5 kg sent` }),
  ).toContainText('Accepted by Priya Sharma');

  // An order can be called off.
  await page.getByRole('button', { name: 'Order stock' }).click();
  dialog = page.getByRole('dialog', { name: 'Order stock for Arera Colony' });
  await expect(dialog.getByLabel(`${beans} (kg)`)).toHaveValue('0.6');
  await dialog.getByRole('button', { name: /^Order \d+ material/ }).click();
  await expect(dialog).toBeHidden();
  await tab(/^Orders/);
  const last = page.getByRole('region', { name: 'Open orders' }).getByRole('listitem').first();
  await last.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();

  // The store never shows up as somewhere to bill (its row opens its stock), and only a manager
  // or store staff can be put there.
  await page.getByRole('link', { name: /^(My outlets|Home)$/ }).click();
  await expect(page.getByRole('link', { name: /Arera Colony.*Bill here/s })).toBeVisible();
  await expect(page.getByRole('link', { name: /Central store.*Bill here/s })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: /Central store.*sending to outlets/s }),
  ).toBeVisible();
  await page.getByRole('link', { name: /Staff & devices/ }).click();
  await page.getByRole('button', { name: 'Add staff' }).click();
  const staff = page.getByRole('dialog', { name: 'Add staff' });
  await expect(staff.getByRole('checkbox', { name: /Central store/ })).toHaveCount(0);
  await staff.getByRole('radio', { name: 'Manager' }).click();
  await expect(staff.getByRole('checkbox', { name: /Central store/ })).toBeVisible();
});
