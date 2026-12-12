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

test('a stamp at the counter: the number on the bill, one tap on their phone, stamped', async ({
  page,
  browser,
}, { project }) => {
  test.skip(project.name !== 'tablet', 'One run: bills at Arera Colony must not cross another run');
  test.setTimeout(120_000);
  const run = Date.now().toString(36).toUpperCase();
  const uid = `04${(Date.now() % 0xffffffffffff).toString(16).toUpperCase().padStart(12, '0')}`;
  const phone = `9${String(Date.now()).slice(-9)}`;

  // The owner: bill match within 5 minutes, 5 stamps at Arera Colony, and a stamp to write.
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /^Loyalty card/ }).click();
  await expect(owner.getByRole('heading', { name: 'The card' })).toBeVisible();
  await owner.getByRole('radio', { name: 'Their number on a bill' }).click();
  await owner.getByLabel('Bill within the last (minutes)').fill('5');
  await owner.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(owner.getByText('Loyalty card saved').first()).toBeVisible();
  const arera = owner.getByRole('listitem').filter({ hasText: 'Arera Colony' });
  await arera.getByLabel('Stamps for a reward').fill('5');
  await arera.getByRole('button', { name: 'Save' }).click();
  await expect(owner.getByText('Saved', { exact: true }).first()).toBeVisible();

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
  const link = linkFromWrites(writes);
  expect(link).toMatch(/\/s\/[0-9a-f-]{36}\?t=[\w-]+&m=0{14}x0{6}$/);
  await owner.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await owner.screenshot({ path: shot('loyalty-owner', project.name), fullPage: true });

  // The counter bills with the customer's number; the paid screen says to tap.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  const bill = page.getByRole('complementary', { name: 'Bill' });
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await bill.getByLabel('Loyalty or customer phone number').fill(phone);
  await bill.getByRole('button', { name: /^Pay / }).click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid.getByText('Tap the stamp on their phone')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('status').filter({ hasText: /^Live$/ })).toBeVisible({
    timeout: 15_000,
  });
  await page.screenshot({ path: shot('loyalty-paid-tap', project.name) });

  // First tap: their number, masked. One tap and the card is theirs.
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await phoneContext.newPage();
  await customer.goto(tapUrl(link, uid, 1));
  await expect(customer.getByText('Is this your number?')).toBeVisible({ timeout: 15_000 });
  await expect(customer.getByLabel(/^Number /)).toHaveText(
    `${phone.slice(0, 2)}•••••${phone.slice(-3)}`,
  );
  await customer.getByLabel('Your name').fill('Asha Verma');
  await customer.screenshot({ path: shot('loyalty-first-tap', project.name) });
  await customer.getByRole('button', { name: 'Yes, that’s me' }).click();
  await expect.poll(() => cardStamps(customer), { timeout: 15_000 }).toMatch(/: 1 of 5 stamps$/);
  await customer.waitForTimeout(1200);
  await customer.screenshot({ path: shot('loyalty-stamped', project.name) });

  // The counter sees who was stamped.
  await expect(paid.getByText('Asha Verma: stamped, 1 of 5')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: shot('loyalty-paid-stamped', project.name) });

  // The same link again (history, a refresh, a copy): never a second stamp.
  await customer.goto(tapUrl(link, uid, 1));
  await expect(customer.getByRole('heading', { name: 'No stamp this time' })).toBeVisible();
  await expect(customer.getByRole('alert')).toContainText('already collected');

  // A new tap with no new bill: no stamp.
  await customer.goto(tapUrl(link, uid, 2));
  await expect(customer.getByRole('heading', { name: 'No stamp this time' })).toBeVisible();
  await expect(customer.getByRole('alert')).toContainText('No bill with your number');

  // Back on the customer's phone later: still signed in, from the cookie.
  await customer.goto(`${CARD}/c/demo-coffee`);
  await expect(customer.getByText('Asha Verma')).toBeVisible();
  expect(await cardStamps(customer)).toMatch(/: 1 of 5 stamps$/);

  // The owner sees the tag working, and puts Arera Colony back on the card's number.
  await owner.reload();
  await expect(owner.getByRole('listitem').filter({ hasText: `Counter ${run}` })).toContainText(
    'Working',
  );
  await arera.getByLabel('Stamps for a reward').fill('');
  await arera.getByRole('button', { name: 'Save' }).click();
  await expect(arera.getByLabel('Stamps for a reward')).toHaveValue('');
  await phoneContext.close();
  await ownerContext.close();
});
