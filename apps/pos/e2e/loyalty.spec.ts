import { expect, test, type Page } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

const CARD = 'http://localhost:5291';

/** The link a tag gets, read back out of the NFC Tools page writes (A2 <page> <4 bytes>). */
function linkFromWrites(line: string): string {
  const bytes: number[] = [];
  for (const cmd of line.split(',')) {
    const page = Number.parseInt(cmd.slice(2, 4), 16);
    if (page < 4 || page > 0x27) continue;
    for (let i = 0; i < 4; i++) bytes.push(Number.parseInt(cmd.slice(4 + i * 2, 6 + i * 2), 16));
  }
  // TLV 03 <len>, record header D1 01 <payload len> 55, prefix 04 = https://
  const payloadLength = bytes[4] ?? 0;
  const uri = bytes.slice(7, 7 + payloadLength - 1);
  return `https://${String.fromCharCode(...uri)}`;
}

/** What the tag itself sends on a tap: its UID and tap count in place of the zeros. */
function tapUrl(link: string, uid: string, count: number): string {
  const url = new URL(link);
  const m = `${uid}x${count.toString(16).toUpperCase().padStart(6, '0')}`;
  return `${CARD}${url.pathname}?t=${url.searchParams.get('t') ?? ''}&m=${m}`;
}

async function cardStamps(page: Page) {
  return page.getByRole('img', { name: /stamps$/ }).getAttribute('aria-label');
}

test('an NFC stamp is set up, tapped by a customer, approved at the counter, and lands on their card', async ({
  page,
  browser,
}, { project }) => {
  test.skip(project.name === 'phone', 'Counter and owner screens; the customer is a phone below');
  test.setTimeout(90_000);
  const run = Date.now().toString(36).toUpperCase();
  const uid = `04${(Date.now() % 0xffffffffffff).toString(16).toUpperCase().padStart(12, '0')}`;
  const phone = `9${String(Date.now()).slice(-9)}`;

  // The owner adds a stamp and gets the NFC Tools lines to write it.
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /^Loyalty card/ }).click();
  await expect(owner.getByRole('heading', { name: 'The card' })).toBeVisible();
  await owner.getByLabel('Stamp name').fill(`Counter ${run}`);
  await owner.getByRole('button', { name: 'Add NFC stamp' }).click();
  const row = owner.getByRole('listitem').filter({ hasText: `Counter ${run}` });
  await expect(row).toContainText('Not tapped yet');
  await row.getByRole('button', { name: 'Write tag' }).click();
  const dialog = owner.getByRole('dialog', { name: `Write “Counter ${run}”` });
  await expect(dialog.locator('code').filter({ hasText: /^3029$/ })).toBeVisible();
  const writes = (await dialog.locator('code').filter({ hasText: /^A204/ }).innerText()).trim();
  // Protection goes on last, so a dropped write never locks out a half-written tag.
  expect(writes.split(',').at(-1)).toMatch(/^A229[C-F]400[0-9A-F]{2}04$/);
  await owner.screenshot({ path: shot('loyalty-write-tag', project.name) });
  const link = linkFromWrites(writes);
  expect(link).toMatch(/\/s\/[0-9a-f-]{36}\?t=[\w-]+&m=0{14}x0{6}$/);
  await owner.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await owner.screenshot({ path: shot('loyalty-owner', project.name), fullPage: true });

  // The counter is open.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  // A customer taps it for the first time: name and number, then the card waits for the counter.
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await phoneContext.newPage();
  await customer.goto(tapUrl(link, uid, 1));
  await customer.getByLabel('Your name').fill('Asha Verma');
  await customer.getByLabel('Mobile number').fill(phone);
  await customer.screenshot({ path: shot('loyalty-first-tap', project.name) });
  await customer.getByRole('button', { name: 'Collect my stamp' }).click();
  await expect(customer.getByText('Waiting for the counter')).toBeVisible({ timeout: 15_000 });
  expect(await cardStamps(customer)).toMatch(/: 0 of \d+ stamps$/);
  await customer.screenshot({ path: shot('loyalty-waiting', project.name) });

  // The counter sees it live and stamps it.
  const stampsButton = page.getByRole('button', { name: /Loyalty stamps, \d+ waiting/ });
  await expect(stampsButton).toBeVisible({ timeout: 15_000 });
  await stampsButton.click();
  const sheet = page.getByRole('dialog', { name: /Loyalty stamps/ });
  const request = sheet.getByRole('listitem').filter({ hasText: phone });
  await expect(request).toContainText('Asha Verma');
  await page.screenshot({ path: shot('loyalty-counter', project.name) });
  await request.getByRole('button', { name: 'Stamp' }).click();
  await expect(page.getByText('Asha Verma: stamped').first()).toBeVisible();

  // The customer's card stamps itself in.
  await expect.poll(() => cardStamps(customer), { timeout: 15_000 }).toMatch(/: 1 of \d+ stamps$/);
  await expect(customer.getByText('Waiting for the counter')).toBeHidden();
  await customer.waitForTimeout(1200);
  await customer.screenshot({ path: shot('loyalty-stamped', project.name) });

  // The same link again (history, a refresh, a copy): never a second stamp.
  await customer.goto(tapUrl(link, uid, 1));
  await expect(customer.getByRole('heading', { name: 'No stamp this time' })).toBeVisible();
  await expect(customer.getByRole('alert')).toContainText('already collected');

  // Back on the customer's phone a day later: still signed in, from the cookie.
  await customer.goto(`${CARD}/c/demo-coffee`);
  await expect(customer.getByText('Asha Verma')).toBeVisible();
  expect(await cardStamps(customer)).toMatch(/: 1 of \d+ stamps$/);

  // The owner sees the tag working.
  await owner.reload();
  await expect(owner.getByRole('listitem').filter({ hasText: `Counter ${run}` })).toContainText(
    'Working',
  );
  await phoneContext.close();
  await ownerContext.close();
});
