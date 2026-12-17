import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('the central store has its own tablet: store staff buy with the rate and send to an outlet', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the owner on a laptop, a store tablet');
  test.slow();
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  const name = `Sonu Store ${stamp}`;
  const cocoa = `Cocoa ${stamp}`;

  await ownerSignIn(page);
  // A material, and the central store (made once; it stays for later runs).
  await page.getByRole('link', { name: /^Inventory/ }).click();
  await page.getByRole('tab', { name: /^Materials/ }).click();
  await page.getByRole('button', { name: 'Add material' }).click();
  const material = page.getByRole('dialog', { name: 'Add a material' });
  await material.getByLabel('Name').fill(cocoa);
  await material.getByRole('radio', { name: /Weight/ }).click();
  await material.getByRole('button', { name: 'Save' }).click();
  await expect(material).toBeHidden();
  await page.getByRole('tab', { name: /^Orders/ }).click();
  const addStore = page.getByRole('button', { name: 'Add a central store' });
  if (await addStore.isVisible()) {
    await addStore.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add store' }).click();
    await expect(page.getByText('Central store added', { exact: true })).toBeVisible();
  }

  // Home lists the store for the owner.
  await page.goto('/home');
  await page.getByRole('link', { name: /Central store.*sending to outlets/s }).click();
  // Its own page, Preparation first: the owner adds what the store makes.
  await expect(page).toHaveURL(/\/central-store$/);
  await expect(page.getByRole('tab', { name: 'Preparation' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('button', { name: 'New preparation' })).toBeVisible();
  await page.screenshot({ path: shot('central-store', 'desktop') });
  await page.goto('/home');

  // Store staff, who work only at the store.
  await page.getByRole('link', { name: /Staff & devices/ }).click();
  await page.getByRole('button', { name: 'Add staff' }).click();
  const editor = page.getByRole('dialog', { name: 'Add staff' });
  await editor.getByLabel('Name').fill(name);
  await editor.getByRole('radio', { name: 'Store' }).click();
  await expect(editor.getByRole('checkbox', { name: /Central store/ })).toBeChecked();
  await expect(editor.getByRole('checkbox', { name: /Arera Colony/ })).toHaveCount(0);
  await editor.getByLabel('PIN').fill('4826');
  await editor.getByRole('button', { name: 'Add staff' }).click();
  await expect(page.getByText('Staff added', { exact: true })).toBeVisible();

  // A tablet for the store.
  await page.getByRole('tab', { name: 'Counter tablets' }).click();
  await page.getByRole('button', { name: 'Add a counter tablet' }).click();
  await page.getByLabel('Outlet').selectOption({ label: 'Central store' });
  await page.getByLabel('Tablet name').fill(`Store ${stamp}`);
  await page.getByRole('button', { name: 'Get a code' }).click();
  const code = (await page.getByLabel(/^Pairing code /).textContent()) ?? '';
  await page.getByRole('button', { name: 'Done' }).click();

  const tabletContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tablet = await tabletContext.newPage();
  await tablet.goto('/login');
  await tablet
    .getByRole('link', { name: 'Setting up a counter (tablet or PC)? Use a pairing code' })
    .click();
  await tablet.getByLabel('Pairing code').fill(code);
  await tablet.getByRole('button', { name: 'Set up tablet' }).click();
  await expect(tablet).toHaveURL(/\/pin$/);
  await pinIn(tablet, name, '4826');

  // The store screen, not billing: stock, orders, purchases; no recipes or profit.
  await expect(tablet).toHaveURL(/\/store$/);
  await expect(tablet.getByRole('button', { name: 'Lock' })).toBeVisible();
  await expect(tablet.getByRole('tab', { name: /Profit/ })).toHaveCount(0);
  await expect(tablet.getByRole('tab', { name: 'Preparation' })).toBeVisible();
  await expect(tablet.getByRole('button', { name: 'New preparation' })).toHaveCount(0);
  await tablet.getByRole('tab', { name: /^Stock/ }).click();

  // 2 kg of cocoa for Rs 1,200: the rate becomes its cost.
  await tablet.getByRole('button', { name: 'Purchase' }).click();
  const purchase = tablet.getByRole('dialog', { name: 'Record a purchase' });
  await purchase.getByLabel('Material 1', { exact: true }).selectOption({ label: cocoa });
  await purchase.getByLabel('Qty (kg)').fill('2');
  await purchase.getByLabel('Amount').fill('1200');
  await purchase.getByRole('button', { name: 'Add ₹1,200 to stock' }).click();
  await expect(purchase).toBeHidden();
  const row = tablet
    .getByRole('table', { name: 'Stock' })
    .getByRole('row', { name: new RegExp(cocoa) });
  await expect(row).toContainText('2 kg');
  await expect(row).toContainText('₹600/kg');
  await tablet.screenshot({ path: shot('store-tablet', 'desktop') });

  // Sends 500 g to Arera Colony: on the way.
  await tablet.getByRole('button', { name: 'Transfer' }).click();
  const send = tablet.getByRole('dialog', { name: 'Send stock to another outlet' });
  await send.getByLabel('To').selectOption({ label: 'Arera Colony' });
  await send.getByLabel('Material 1', { exact: true }).selectOption({ label: cocoa });
  await send.getByLabel('Qty (kg)').fill('0.5');
  await send.getByRole('button', { name: 'Save' }).click();
  await expect(send).toBeHidden();
  await expect(row).toContainText('1.5 kg');
  await tablet.getByRole('tab', { name: /^Orders/ }).click();
  await expect(tablet.getByRole('listitem').filter({ hasText: `${cocoa} 500 g` })).toContainText(
    'Waiting for Arera Colony to accept it',
  );
  await tabletContext.close();
});
