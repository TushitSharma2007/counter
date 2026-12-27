import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('the customer follows their bill on a second screen, then rates the visit', async ({
  page,
  browser,
}, info) => {
  const project = info.project.name;
  test.skip(project === 'phone', 'a counter with a second screen');
  test.slow();
  const comment = `Lovely chai ${String(Date.now()).slice(-6)}`;

  await page.addInitScript(() => {
    const w = window as unknown as { slips: string[] };
    w.slips = [];
    window.print = () => {
      w.slips.push(document.getElementById('print-root')?.innerHTML ?? '');
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  await page.getByRole('button', { name: 'This counter' }).click();
  const sheet = page.getByRole('dialog', { name: /This counter/ });
  await page.screenshot({ path: shot('this-counter', project) });
  const opening = page.waitForEvent('popup');
  await sheet.getByRole('button', { name: 'Open customer screen' }).click();
  const customer = await opening;
  await expect(customer.getByText('Demo Coffee Co.')).toBeVisible();
  await customer.screenshot({ path: shot('customer-idle', project) });

  // Ringing up shows there at once.
  const bill = page.getByRole('complementary', { name: 'Bill' });
  for (const item of ['Masala Chai', 'Masala Chai', 'Veg Puff']) {
    await page.getByRole('button', { name: new RegExp(`^${item},`) }).click();
  }
  await expect(customer.getByRole('listitem')).toHaveCount(2);
  await expect(customer.locator('footer')).toContainText('₹137');
  await customer.screenshot({ path: shot('customer-bill', project) });

  // The UPI QR covers the bill, and goes when the customer pays cash instead.
  await bill.getByRole('button', { name: 'Pay ₹137' }).click();
  const pay = page.getByRole('dialog');
  await pay.getByRole('radio', { name: 'UPI', exact: true }).click();
  await expect(customer.getByRole('img', { name: 'UPI QR for ₹137' })).toBeVisible();
  await customer.screenshot({ path: shot('customer-upi', project) });
  await pay.getByRole('radio', { name: 'Cash', exact: true }).click();
  await expect(customer.getByRole('img', { name: /UPI QR/ })).toHaveCount(0);
  await pay.getByRole('button', { name: 'Bill paid' }).click();

  await expect(customer.getByText('Thank you')).toBeVisible();
  await expect(customer.getByRole('img', { name: 'QR to rate your visit' })).toBeVisible();
  await customer.screenshot({ path: shot('customer-paid', project) });

  // The printed bill asks too, and WhatsApp sends the eBill, which asks on the same page.
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await paid.getByRole('button', { name: /Print/ }).first().click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { slips: string[] }).slips.at(-1) ?? ''))
    .toContain('QR to rate your visit');
  const sent = (await paid.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')) ?? '';
  const text = decodeURIComponent(sent);
  expect(text).toContain('₹137');
  const link = /https?:\/\/\S+\/ebill\?b=[0-9a-f-]+/.exec(text)?.[0] ?? '';
  expect(link).toContain('/ebill?b=');
  await paid.getByRole('button', { name: 'New bill' }).click();
  await expect(customer.getByText('Thank you')).toBeHidden();

  // The customer's own phone: no sign-in, no POS.
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await phoneContext.newPage();
  await phone.goto(link);
  const receipt = phone.getByRole('article', { name: /^Receipt / });
  await expect(receipt).toBeVisible({ timeout: 20_000 });
  await expect(receipt).toContainText('Masala Chai × 2');
  await expect(receipt).toContainText('Veg Puff');
  await expect(receipt).toContainText('Tax invoice');
  await expect(receipt.getByRole('img', { name: 'QR to rate your visit' })).toHaveCount(0);
  await expect(phone.getByRole('button', { name: 'Save as PDF' })).toBeVisible();
  await phone.screenshot({ path: shot('ebill-page', project), fullPage: true });
  await expect(phone.getByRole('heading', { name: 'How was it?' })).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Send' })).toBeDisabled();
  await phone.getByRole('radio', { name: /^4 stars/ }).click();
  await phone.getByRole('textbox').fill(comment);
  await phone.screenshot({ path: shot('feedback-page', project) });
  await phone.getByRole('button', { name: 'Send' }).click();
  await expect(phone.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  await phone.reload();
  await expect(phone.getByRole('heading', { name: /already rated/ })).toBeVisible();
  // The rating page from the printed QR knows it too.
  await phone.goto(link.replace('/ebill?', '/feedback?'));
  await expect(phone.getByRole('heading', { name: /already rated/ })).toBeVisible();
  await phone.goto('/ebill?b=nonsense');
  await expect(phone.getByRole('heading', { name: /can’t find this bill/ })).toBeVisible();
  await phone.goto('/feedback?b=nonsense');
  await expect(phone.getByRole('heading', { name: /can’t find this bill/ })).toBeVisible();
  await phoneContext.close();

  // The owner reads it on their phone.
  const ownerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /^Feedback/ }).click();
  await expect(owner.getByText(comment)).toBeVisible();
  await owner.screenshot({ path: shot('ratings', project) });
  await owner.setViewportSize({ width: 1280, height: 800 });
  await owner.screenshot({ path: shot('ratings-wide', project) });
  await ownerContext.close();

  // Locking the counter clears the customer's screen.
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await expect(customer.locator('footer')).toContainText('₹49');
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(customer.locator('footer')).toHaveCount(0);
  await expect(customer.getByText('Demo Coffee Co.')).toBeVisible();
});
