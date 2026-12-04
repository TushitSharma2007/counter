import { expect, test } from '@playwright/test';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

const shot = (name: string) => `screenshots/${name}.png`;

test('sign up a café, the owner sets a password, renew it, and a lapsed café locks', async ({
  page,
  browser,
}) => {
  const stamp = String(Date.now()).slice(-6);
  const cafe = `Chai Sutta Test ${stamp}`;
  const email = `owner-${stamp}@example.com`;

  // The list has the demo café, with its customer ID.
  await page.goto('/');
  await expect(page.getByRole('table', { name: 'Cafés' })).toContainText('Demo Coffee Co.');
  await expect(page.getByRole('table', { name: 'Cafés' })).toContainText(/C-\d{4}/);
  await page.screenshot({ path: shot('hq-cafes') });

  // New café: business, owner, two outlets, a 14-day trial.
  await page.getByRole('link', { name: 'New café' }).click();
  await page.getByLabel('Business name').fill(cafe);
  await page.getByLabel('Owner’s name').fill('Meera Iyer');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mobile (for WhatsApp)').fill('9876543210');
  await page.getByLabel('Outlet 1 name').fill('MP Nagar');
  await page.getByLabel('Bill code').first().fill('mpn');
  await page.getByLabel('City').first().fill('Bhopal');
  await page.getByRole('button', { name: 'Add another outlet' }).click();
  await page.getByLabel('Outlet 2 name').fill('Kolar Road');
  await page.getByLabel('Bill code').nth(1).fill('KLR');
  await page.getByRole('button', { name: '14-day trial' }).click();
  await page.screenshot({ path: shot('hq-new-cafe'), fullPage: true });
  await page.getByRole('button', { name: 'Create café' }).click();

  await expect(page.getByRole('heading', { name: `${cafe} is set up` })).toBeVisible();
  const link = await page.getByRole('textbox', { name: 'Set-up link' }).inputValue();
  // Our own page with the one-time code: link previews can open it without spending the code.
  expect(link).toMatch(/\/welcome\?token=[^&]+&type=invite$/);
  await expect(page.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/919876543210\?text=/,
  );
  await page.screenshot({ path: shot('hq-created') });

  // The owner opens the link on their phone and chooses a password.
  const phone = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const owner = await phone.newPage();
  await owner.goto(link);
  // A preview (or a second look) must not spend it: reload, then Continue still works.
  await owner.reload();
  await expect(owner.getByRole('heading', { name: 'Welcome to Counter' })).toBeVisible();
  await owner.getByRole('button', { name: 'Continue' }).click();
  await expect(owner.getByRole('heading', { name: 'Welcome, Meera' })).toBeVisible();
  await owner.getByLabel('New password').fill('chai-sutta-2026');
  await owner.getByLabel('Type it again').fill('chai-sutta-2026');
  await owner.screenshot({ path: shot('pos-welcome') });
  await owner.getByRole('button', { name: 'Save password and continue' }).click();
  await expect(owner).toHaveURL(/\/home$/);
  await expect(owner.getByRole('link', { name: /Kolar Road/ })).toBeVisible();
  // A 14-day trial ends within a week? No: 13 days left, so no notice yet.
  await expect(owner.getByRole('link', { name: /^Menu/ })).toBeVisible();

  // Back in HQ: the café's page, renew for a month, paid by UPI.
  await page.getByRole('link', { name: `Open ${cafe}` }).click();
  await expect(page.getByRole('heading', { name: cafe })).toBeVisible();
  await expect(page.getByRole('region', { name: 'People' })).toContainText('Meera Iyer');
  await page.getByRole('button', { name: 'Renew' }).click();
  const renew = page.getByRole('dialog', { name: 'Add a period' });
  await renew.getByLabel('Agreed price').fill('1499');
  await renew.getByRole('switch', { name: 'Paid' }).click();
  await renew.getByLabel('Reference (UTR, cheque no.)').fill('UTR 4021 7781 2290');
  await renew.getByRole('button', { name: 'Add period' }).click();
  const periods = page.getByRole('table', { name: 'Subscription periods' });
  await expect(periods).toContainText('₹1,499');
  await expect(periods).toContainText('UTR 4021 7781 2290');
  await page.screenshot({ path: shot('hq-cafe'), fullPage: true });

  // Let it lapse: both periods ended a month ago, so past the 7 grace days.
  const ago = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
  const ended = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  // Each period picked by what it is (the list re-sorts by date after every save).
  for (const which of ['₹1,499', 'Free']) {
    const row = periods.getByRole('row').filter({ hasText: which });
    await row.getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit period' });
    await edit.getByLabel('Starts on').fill(ago);
    await edit.getByLabel('Ends on (last day)').fill(ended);
    await edit.getByRole('button', { name: 'Save period' }).click();
    await expect(edit).toBeHidden();
    await expect(row).toContainText(String(new Date(`${ended}T00:00:00Z`).getUTCFullYear()));
  }
  await expect(page.getByRole('main')).toContainText('Locked');

  // The owner: billing still there, back office locked, and the routes send them back.
  await owner.reload();
  await expect(owner.getByRole('alert')).toContainText('Menu, staff and reports are locked');
  await expect(owner.getByRole('link', { name: /Kolar Road/ })).toBeVisible();
  await expect(owner.getByRole('link', { name: /^Menu/ })).toBeHidden();
  await owner.screenshot({ path: shot('pos-locked') });
  await owner.goto('http://localhost:5290/menu');
  await expect(owner).toHaveURL(/\/home$/);
  await phone.close();
});

test('the HQ server only answers its own page', async ({ request }) => {
  const res = await request.get('/api/cafes');
  expect(res.status()).toBe(403);
  const ok = await request.get('/api/cafes', { headers: { 'x-counter-hq': '1' } });
  expect(ok.status()).toBe(200);
});
