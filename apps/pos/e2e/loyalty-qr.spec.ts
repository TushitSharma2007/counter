import { qrStep, signQr } from '@repo/loyalty-core';
import { expect, test, type Page } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

const CARD = 'http://localhost:5291';

interface Pairing {
  pointId: string;
  secret: string;
  offsetMs: number;
}

/** The code a paired screen is showing right now, worked out from its pairing (as it does). */
async function currentCode(screen: Page, ahead = 0): Promise<string> {
  const raw = await screen.evaluate(() => localStorage.getItem('imprint.qrScreen'));
  const p = JSON.parse(raw ?? '{}') as Pairing;
  return signQr(p.secret, p.pointId, qrStep(Date.now() + p.offsetMs) + ahead);
}

/** Reads the pairing code out of the owner's Pair dialog. */
async function pairingCode(owner: Page, label: string): Promise<string> {
  const dialog = owner.getByRole('dialog', { name: `Pair “${label}”` });
  const code = dialog.getByLabel(/^Pairing code /);
  await expect(code).toHaveText(/^[A-Z2-9]{8}$/);
  const text = await code.innerText();
  await owner.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  return text;
}

test('phones without NFC: the counter shows a stamp QR, the customer scans it, and the loyalty console sees them', async ({
  page,
  browser,
}, { project }) => {
  test.skip(project.name !== 'tablet', 'One run: bills at Arera Colony must not cross another run');
  test.setTimeout(180_000);
  const run = Date.now().toString(36).toUpperCase();
  const phone = `8${String(Date.now()).slice(-9)}`;
  const label = `QR ${run}`;

  // The owner adds a QR screen at Arera Colony and gets a pairing code.
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /^Loyalty card/ }).click();
  await expect(owner.getByRole('heading', { name: 'The card' })).toBeVisible();
  await owner.getByRole('radio', { name: 'QR screen' }).click();
  await owner.getByLabel('Outlet', { exact: true }).selectOption({ label: 'Arera Colony' });
  await owner.getByLabel('Screen name').fill(label);
  await owner.getByRole('button', { name: 'Add QR screen' }).click();
  const row = owner.getByRole('listitem').filter({ hasText: label });
  await expect(row).toContainText('No device yet');
  await row.getByRole('button', { name: 'Pair a device' }).click();
  const counterCode = await pairingCode(owner, label);

  // The counter tablet pairs itself under This counter.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  await page.getByRole('button', { name: 'This counter' }).click();
  const sheet = page.getByRole('dialog', { name: /This counter/ });
  await sheet.getByLabel('Pairing code').fill(counterCode);
  await sheet.getByRole('button', { name: 'Pair this counter' }).click();
  await expect(sheet.getByText(label)).toBeVisible();
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(row).toContainText('Paired', { timeout: 10_000 });

  // A bill with the customer's number: the paid screen shows the QR next to "tap the stamp".
  const bill = page.getByRole('complementary', { name: 'Bill' });
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await bill.getByLabel('Loyalty or customer phone number').fill(phone);
  await bill.getByRole('button', { name: /^Pay / }).click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await expect(
    paid.getByRole('img', { name: 'Scan with your phone camera to collect your stamp' }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('status').filter({ hasText: /^Live$/ })).toBeVisible({
    timeout: 15_000,
  });
  await page.screenshot({ path: shot('loyalty-qr-paid', project.name) });

  // The customer scans it with their camera: first time, they confirm the number on the bill.
  const code = await currentCode(page);
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await phoneContext.newPage();
  await customer.goto(`${CARD}/q/${code}`);
  await expect(customer.getByText('Is this your number?')).toBeVisible({ timeout: 15_000 });
  await customer.getByLabel('Your name').fill('Neel Kapoor');
  await customer.getByRole('button', { name: 'Yes, that’s me' }).click();
  await expect
    .poll(() => customer.getByRole('img', { name: /stamps$/ }).getAttribute('aria-label'), {
      timeout: 15_000,
    })
    .toMatch(/: 1 of \d+ stamps$/);
  await expect(paid.getByText(/^Neel Kapoor: stamped, 1 of/)).toBeVisible({ timeout: 15_000 });

  // The same code again: never a second stamp. A made-up code: not recognised.
  await customer.goto(`${CARD}/q/${code}`);
  await expect(customer.getByRole('alert')).toContainText('already collected');
  await customer.goto(`${CARD}/q/AZLzpFtsfY6foLHC0-T1BgOSFHRIhOmdCjS5dYW0ZrE`);
  await expect(customer.getByRole('alert')).toContainText('isn’t recognised');

  // A spare phone as the counter display: pairing it moves the QR there.
  await row.getByRole('button', { name: 'Pair another device' }).click();
  const displayCode = await pairingCode(owner, label);
  const displayContext = await browser.newContext({ viewport: { width: 800, height: 1280 } });
  const display = await displayContext.newPage();
  await display.goto(`${CARD}/display`);
  await display.getByLabel('Pairing code').fill(displayCode);
  await display.getByRole('button', { name: 'Pair' }).click();
  await expect(display.getByText('Collect your stamp')).toBeVisible();
  await expect(display.getByText('Arera Colony')).toBeVisible();
  await expect(
    display.getByRole('img', { name: 'Scan with your phone camera to collect your stamp' }),
  ).toBeVisible();
  await display.screenshot({ path: shot('loyalty-qr-display', project.name) });
  // The counter's old pairing no longer makes good codes (the next one, so it isn't the code
  // this phone already used).
  await customer.goto(`${CARD}/q/${await currentCode(page, 1)}`);
  await expect(customer.getByRole('alert')).toContainText('isn’t recognised');

  // The loyalty console on the Imprint site (cafés on another POS): the same owner login.
  const consoleContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const desk = await consoleContext.newPage();
  await desk.goto(`${CARD}/merchant`);
  await desk.getByLabel('Email').fill('owner@demo-coffee.test');
  await desk.getByLabel('Password').fill('demo-owner-2026');
  await desk.getByRole('button', { name: 'Sign in' }).click();
  await expect(desk.getByRole('heading', { name: /^Stamps waiting/ })).toBeVisible();
  await expect(desk.getByRole('heading', { name: 'Use a reward' })).toBeVisible();
  await desk.screenshot({ path: shot('loyalty-console-desk', project.name), fullPage: true });
  await desk.getByRole('tab', { name: 'Customers' }).click();
  await desk.getByLabel('Search').fill(phone.slice(-4));
  await expect(desk.getByRole('row').filter({ hasText: 'Neel Kapoor' })).toContainText(
    'Arera Colony',
  );
  await desk.getByRole('tab', { name: 'Activity' }).click();
  await expect(desk.getByRole('listitem').filter({ hasText: phone }).first()).toContainText(
    'Scanned',
  );
  await desk.screenshot({ path: shot('loyalty-console-activity', project.name), fullPage: true });
  await desk.getByRole('tab', { name: 'Card' }).click();
  await expect(desk.getByRole('heading', { name: 'The card' })).toBeVisible();
  // The owner's phone.
  await desk.setViewportSize({ width: 390, height: 844 });
  await desk.screenshot({ path: shot('loyalty-console-phone', project.name), fullPage: true });

  // Tidy up: switch the QR screen off.
  await row.getByRole('button', { name: 'Switch off' }).click();
  await expect(row).toContainText('Off');
  await consoleContext.close();
  await displayContext.close();
  await phoneContext.close();
  await ownerContext.close();
});
