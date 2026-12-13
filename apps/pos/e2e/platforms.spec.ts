import { expect, test, type Page } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

const PHONE = { width: 390, height: 844 };

/** Both pictures of an owner's page: at this project's size, and on their phone. */
async function bothShots(page: Page, name: string, project: string) {
  await page.screenshot({ path: shot(name, project) });
  const size = page.viewportSize();
  await page.setViewportSize(PHONE);
  await page.screenshot({ path: shot(`${name}-owner`, project) });
  if (size) await page.setViewportSize(size);
}

test('a Zomato order is billed at their prices, cooked, and checked against what they paid', async ({
  page,
  browser,
}, info) => {
  const project = info.project.name;
  test.skip(project === 'phone', 'the counter is a tablet or a PC');
  test.slow();
  const orderId = String(Date.now()).slice(-7);

  // The owner, on their own phone: 20% dearer than the menu, 25% kept, Veg Puff at its own price.
  const phone = await browser.newContext();
  const owner = await phone.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /Zomato and Swiggy/ }).click();
  await expect(owner.getByRole('radiogroup', { name: 'Days' })).toBeVisible();
  // Payouts left by an earlier run would cover today.
  const remove = owner.getByRole('button', { name: /^Remove the Zomato payout/ });
  await expect(owner.getByText('Loading…')).toHaveCount(0);
  while ((await remove.count()) > 0) {
    const left = await remove.count();
    await remove.first().click();
    await owner.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(remove).toHaveCount(left - 1);
  }
  await owner.getByRole('button', { name: 'Set up', exact: true }).click();
  const setUp = owner.getByRole('dialog', { name: 'Zomato and Swiggy' });
  await setUp.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  const on = setUp.getByRole('switch', { name: 'Take Zomato orders at Arera Colony' });
  if ((await on.getAttribute('aria-checked')) === 'false') await on.click();
  await setUp.getByLabel('They keep').fill('80');
  await expect(setUp.getByText('Between 0 and 75')).toBeVisible();
  await setUp.getByLabel('They keep').fill('25');
  await setUp.getByLabel('Their prices above your menu').fill('20');
  await setUp.getByLabel('Find an item').fill('Veg Puff');
  await setUp.getByLabel('Veg Puff on Zomato').fill('60');
  await bothShots(owner, 'platform-setup', project);
  await setUp.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(owner.getByText('Zomato saved', { exact: true })).toBeVisible();

  await page.addInitScript(() => {
    const w = window as unknown as { slips: string[] };
    w.slips = [];
    window.print = () => {
      w.slips.push(document.getElementById('print-root')?.textContent ?? '');
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  const lastSlip = () =>
    page.evaluate(() => (window as unknown as { slips: string[] }).slips.at(-1) ?? '');
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  // Items first, then "it's a Zomato order": the prices follow.
  const bill = page.getByRole('complementary', { name: 'Bill' });
  for (const item of ['Masala Chai', 'Masala Chai', 'Veg Puff']) {
    await page.getByRole('button', { name: new RegExp(`^${item},`) }).click();
  }
  await expect(bill.getByRole('button', { name: 'Pay ₹137' })).toBeVisible();
  await bill.getByRole('radio', { name: 'Delivery' }).click();
  await bill.getByRole('radio', { name: 'Zomato' }).click();
  // Chai ₹49 + 20% = ₹59 each, the puff at its own ₹60. No GST, no payment mode, no phone number.
  await expect(bill.getByRole('button', { name: 'Save ₹178' })).toBeVisible();
  await expect(bill.getByText(/GST \(CGST/)).toHaveCount(0);
  await expect(bill.getByRole('radiogroup', { name: 'Payment mode' })).toHaveCount(0);
  await expect(bill.getByLabel('Loyalty or customer phone number')).toHaveCount(0);
  await bill.getByLabel('Zomato order ID').fill(orderId);
  await page.screenshot({ path: shot('platform-bill', project) });
  // Changing their mind puts the menu prices back.
  await bill.getByRole('radio', { name: 'Our own' }).click();
  await expect(bill.getByRole('button', { name: 'Pay ₹137' })).toBeVisible();
  await bill.getByRole('radio', { name: 'Zomato' }).click();
  await bill.getByLabel('Zomato order ID').fill(orderId);

  // To the kitchen, with where it's from on the ticket; then picked up again at the same prices.
  await bill.getByRole('button', { name: 'KOT & Print' }).click();
  await expect.poll(lastSlip).toContain(`Zomato${orderId}`);
  await page.getByRole('button', { name: 'Kitchen', exact: true }).click();
  const running = page.getByRole('dialog');
  await running
    .getByRole('button', { name: new RegExp(`Zomato ${orderId}`) })
    .first()
    .click();
  await expect(bill.getByRole('heading', { name: new RegExp(`Zomato ${orderId}`) })).toBeVisible();
  await expect(bill.getByRole('radiogroup', { name: 'Order type' })).toHaveCount(0);

  await bill.getByRole('button', { name: 'Save ₹178' }).click();
  const save = page.getByRole('dialog', { name: 'Zomato order' });
  await expect(save.getByLabel('Zomato order ID')).toHaveValue(orderId);
  await page.screenshot({ path: shot('platform-save', project) });
  await save.getByRole('button', { name: 'Save bill' }).click();
  const saved = page.getByRole('dialog', { name: 'Zomato order saved' });
  await expect(saved.getByText(`Zomato ${orderId}`)).toBeVisible();
  await expect(saved.getByText('Order bill')).toBeVisible();
  await expect(saved.getByText('Paid to Zomato')).toBeVisible();
  await expect(saved.getByText(/CGST 2/)).toHaveCount(0);
  await expect(saved.getByRole('img', { name: 'QR to rate your visit' })).toHaveCount(0);
  await page.screenshot({ path: shot('platform-saved', project) });
  await saved.getByRole('button', { name: 'New bill' }).click();
  // The next customer is an ordinary one.
  await expect(bill.getByRole('radio', { name: 'Takeaway' })).toBeChecked();

  // The same ID again is pointed out.
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await bill.getByRole('radio', { name: 'Delivery' }).click();
  await bill.getByRole('radio', { name: 'Zomato' }).click();
  await bill.getByRole('button', { name: 'Save ₹59' }).click();
  await expect(save.getByRole('button', { name: 'Save bill' })).toBeDisabled();
  await save.getByLabel('Zomato order ID').fill(orderId);
  await expect(save.getByText(/Already billed as ARC-/)).toBeVisible();
  await save.getByRole('button', { name: 'Back' }).click();
  await bill.getByRole('button', { name: 'Clear bill' }).click();

  // In the day's sales, but not expected in the drawer.
  await page.getByRole('button', { name: 'Cash drawer' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Zomato, Swiggy')).toBeVisible();
  await expect(drawer.getByText('₹178').first()).toBeVisible();
  await expect(drawer.getByText('₹2,000').first()).toBeVisible();

  // The owner sees it waiting, and adds what came to the bank: ₹10 short.
  await expect(async () => {
    await owner.reload();
    await expect(owner.getByText(/since/).first()).toBeVisible({ timeout: 3000 });
  }).toPass();
  const waiting = owner.getByRole('region', { name: 'Still to be paid to you' });
  const row = waiting.getByRole('listitem').filter({ hasText: 'Zomato, Arera Colony' });
  await bothShots(owner, 'platform-waiting', project);
  await row.getByRole('button', { name: 'Add payout' }).click();
  const payout = owner.getByRole('dialog', { name: 'Add a payout' });
  const expects = payout.getByText(/You should get about/);
  await expect(expects).toBeVisible();
  const due = Number(
    /about ₹([\d,.]+)\./.exec((await expects.textContent()) ?? '')?.[1]?.replace(/,/g, ''),
  );
  expect(due).toBeGreaterThan(133);
  await payout.getByLabel('Received in the bank').fill((due - 10).toFixed(2));
  await payout.getByLabel('Reference (optional)').fill('UTR 4471');
  await owner.screenshot({ path: shot('platform-payout', project) });
  await payout.getByRole('button', { name: 'Save payout' }).click();
  const paid = owner.getByRole('region', { name: 'What they paid' });
  await expect(paid.getByText('₹10 short').first()).toBeVisible();
  await expect(row).toHaveCount(0);
  await bothShots(owner, 'platform-paid', project);

  // And it comes off the profit.
  await owner.goto('/expenses');
  await owner.getByRole('tab', { name: /Profit/ }).click();
  await expect(owner.getByText('Kept by Zomato and Swiggy')).toBeVisible();
  await phone.close();
});
