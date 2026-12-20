import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

const rupees = (text: string | null) => Number((text ?? '').replace(/[^\d]/g, ''));

test('the owner watches a bill land on the dashboard without refreshing', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'tablet', 'one run: a tablet bills, the owner’s phone watches');

  // The owner's phone, on the dashboard.
  const phoneContext = await browser.newContext({
    viewport: { width: 412, height: 915 },
    hasTouch: true,
  });
  const phone = await phoneContext.newPage();
  await ownerSignIn(phone);
  await phone.getByRole('link', { name: /^All outlets/ }).click();
  await expect(phone).toHaveURL(/\/dashboard$/);
  const sales = phone.getByRole('group', { name: 'Gross sales' });
  await expect(sales).toBeVisible();
  const before = rupees(await sales.locator('span').nth(1).textContent());

  // The week's target: ₹70,000 at Arera Colony, so ₹10,000 a day.
  const target = phone.getByRole('region', { name: 'Sales target' });
  await target.getByRole('button', { name: /^(Set week|Week) target$/ }).click();
  const setTarget = phone.getByRole('dialog', { name: 'Weekly target' });
  await setTarget.getByLabel('Arera Colony').fill('70000');
  await expect(setTarget).toContainText('₹10,000 a day');
  await setTarget.getByRole('button', { name: 'Save' }).click();
  await expect(setTarget).toBeHidden();
  await phone.getByLabel('Outlet', { exact: true }).selectOption({ label: 'Arera Colony' });
  await expect(target).toContainText('₹70,000');
  await expect(target.getByRole('meter', { name: 'Today' })).toBeVisible();
  await expect(target).toContainText(/of ₹10,000/);

  // A busy day: today's own target, ₹15,000, instead of a seventh of the week.
  await target.getByRole('button', { name: 'Day target' }).click();
  const setDay = phone.getByRole('dialog', { name: 'Day target' });
  await setDay.getByLabel('Arera Colony').fill('15000');
  await setDay.getByRole('button', { name: 'Save' }).click();
  await expect(setDay).toBeHidden();
  await expect(target).toContainText(/of ₹15,000 · set for the day/);
  // Blank again: back to a seventh of the week.
  await target.getByRole('button', { name: 'Day target' }).click();
  await expect(setDay.getByLabel('Arera Colony')).toHaveValue('15000');
  await setDay.getByLabel('Arera Colony').fill('');
  await setDay.getByRole('button', { name: 'Save' }).click();
  await expect(setDay).toBeHidden();
  await expect(target).toContainText(/of ₹10,000 · a seventh of the week/);
  await phone.getByLabel('Outlet', { exact: true }).selectOption({ label: 'All outlets' });

  // At the counter: a Masala Chai (₹49), cash.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  await page.getByRole('button', { name: /^Masala Chai,/ }).click();
  await page
    .getByRole('complementary', { name: 'Bill' })
    .getByRole('button', { name: 'Pay ₹49' })
    .click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await page
    .getByRole('dialog', { name: 'Bill paid' })
    .getByRole('button', { name: 'New bill' })
    .click();

  // The phone ticks up by ₹49 on its own: Realtime, no reload.
  await expect
    .poll(async () => rupees(await sales.locator('span').nth(1).textContent()), { timeout: 30_000 })
    .toBe(before + 49);
  await expect(phone.getByRole('region', { name: 'Best selling items' })).toContainText(
    'Masala Chai',
  );
  await expect(phone.getByRole('region', { name: 'Outlets' })).toContainText('Arera Colony');
  await phone.screenshot({ path: shot('dashboard', 'phone'), fullPage: true });

  await phone.setViewportSize({ width: 1440, height: 900 });
  await phone.screenshot({ path: shot('dashboard', 'desktop'), fullPage: true });
  await phoneContext.close();
});
