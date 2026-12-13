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

test('a stamp at the counter: the number on the bill, one tap on their phone, stamped, then the free reward on a bill', async ({
  page,
  browser,
}, { project }) => {
  test.skip(project.name !== 'tablet', 'One run: bills at Arera Colony must not cross another run');
  test.setTimeout(180_000);
  const run = Date.now().toString(36).toUpperCase();
  const uid = `04${(Date.now() % 0xffffffffffff).toString(16).toUpperCase().padStart(12, '0')}`;
  const phone = `9${String(Date.now()).slice(-9)}`;

  // The owner: a free Cold Coffee, bill match within 5 minutes, 3 stamps at Arera Colony, and a
  // stamp to write.
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /^Loyalty card/ }).click();
  await expect(owner.getByRole('heading', { name: 'The card' })).toBeVisible();
  await owner.getByRole('radio', { name: 'Their number on a bill' }).click();
  await owner.getByLabel('Bill within the last (minutes)').fill('5');
  await owner.getByLabel('Reward: a free…').selectOption({ label: 'Cold Coffee' });
  await owner.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(owner.getByText('Loyalty card saved').first()).toBeVisible();
  const arera = owner
    .getByRole('region', { name: 'Stamps at each outlet' })
    .getByRole('listitem')
    .filter({ hasText: 'Arera Colony' });
  /** Sets Arera Colony's own number (an earlier run may have left it set already). */
  const areraStamps = async (value: string) => {
    await arera.getByLabel('Stamps for a reward').fill(value);
    const save = arera.getByRole('button', { name: 'Save' });
    if (await save.isEnabled()) {
      await save.click();
      await expect(save).toBeDisabled();
    }
  };
  await areraStamps('3');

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
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  const billWithNumber = async () => {
    await page.getByRole('button', { name: /^Masala Chai,/ }).click();
    await bill.getByLabel('Loyalty or customer phone number').fill(phone);
    await bill.getByRole('button', { name: /^Pay / }).click();
    await page
      .getByRole('dialog', { name: 'Take payment' })
      .getByRole('button', { name: 'Bill paid' })
      .click();
    await expect(paid.getByText('Tap the stamp on their phone')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('status').filter({ hasText: /^Live$/ })).toBeVisible({
      timeout: 15_000,
    });
  };
  await billWithNumber();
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
  await expect.poll(() => cardStamps(customer), { timeout: 15_000 }).toMatch(/: 1 of 3 stamps$/);
  await customer.waitForTimeout(1200);
  await customer.screenshot({ path: shot('loyalty-stamped', project.name) });

  // The counter sees who was stamped.
  await expect(paid.getByText('Asha Verma: stamped, 1 of 3')).toBeVisible({ timeout: 15_000 });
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
  expect(await cardStamps(customer)).toMatch(/: 1 of 3 stamps$/);

  // Two more visits: a returning customer is stamped at once, and the third fills the card.
  for (const [tap, stamped] of [
    [3, 'Asha Verma: stamped, 2 of 3'],
    [4, 'Asha Verma: stamped, and the card is full'],
  ] as const) {
    await paid.getByRole('button', { name: 'New bill' }).click();
    await billWithNumber();
    await customer.goto(tapUrl(link, uid, tap));
    await expect(paid.getByText(stamped)).toBeVisible({ timeout: 15_000 });
  }
  await expect(customer.getByLabel(/^Code [A-Z0-9]{6}$/)).toBeVisible({ timeout: 15_000 });
  const code = (
    (await customer.getByLabel(/^Code [A-Z0-9]{6}$/).getAttribute('aria-label')) ?? ''
  ).slice(5);
  await customer.screenshot({ path: shot('loyalty-reward', project.name), fullPage: true });

  // Next visit, just for the free coffee: the code puts it on the bill at ₹0.
  await paid.getByRole('button', { name: 'New bill' }).click();
  await page.getByRole('button', { name: /^Loyalty stamps/ }).click();
  const desk = page.getByRole('dialog', { name: /Loyalty stamps/ });
  await desk.getByLabel('Code on the customer’s card').fill(code);
  await desk.getByRole('button', { name: 'Use reward' }).click();
  await expect(page.getByText('Free Cold Coffee is on the bill at ₹0').first()).toBeVisible();
  await expect(bill).toContainText('Cold Coffee');
  await expect(bill).toContainText('Loyalty reward');
  await page.screenshot({ path: shot('loyalty-reward-on-bill', project.name) });
  await bill.getByRole('button', { name: /^Pay / }).click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await expect(paid).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Live$/ })).toBeVisible({
    timeout: 15_000,
  });

  // The owner sees the reward given, with its bill, and the tag working. Then puts Arera
  // Colony back on the card's number.
  const given = owner.getByRole('listitem').filter({ hasText: 'Free Cold Coffee · Asha Verma' });
  // The bill number arrives once the ₹0 bill has synced.
  await expect(async () => {
    await owner.reload();
    await owner.getByRole('tab', { name: 'Rewards' }).click();
    await expect(given.first()).toContainText(/bill ARC-/, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(given.first()).toContainText('Given');
  await owner.screenshot({ path: shot('loyalty-rewards-list', project.name), fullPage: true });
  await owner.getByRole('tab', { name: 'Card' }).click();
  await expect(owner.getByRole('listitem').filter({ hasText: `Counter ${run}` })).toContainText(
    'Working',
  );
  await areraStamps('');
  await phoneContext.close();
  await ownerContext.close();
});
