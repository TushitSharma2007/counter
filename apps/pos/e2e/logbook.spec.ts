import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('count the drawer note by note, pay an expense from it, close short, and the owner reads it', async ({
  page,
  browser,
}, info) => {
  test.skip(
    info.project.name !== 'tablet',
    'one run: a tablet keeps the drawer, a laptop reads it',
  );
  const reason = `Milk from Sanchi ${String(Date.now()).slice(-5)}`;

  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await expect(page.getByRole('heading', { name: 'Start the day' })).toBeVisible();
  // Opening cash counted note by note: four ₹500s.
  await page.getByRole('radio', { name: 'Count notes' }).click();
  await page.getByLabel('₹500 count').fill('4');
  await page.screenshot({ path: shot('start-day', info.project.name) });
  await page.getByRole('button', { name: 'Start the day with ₹2,000' }).click();

  // One Veg Puff (₹39), paid in cash.
  await page.getByRole('button', { name: /^Veg Puff,/ }).click();
  await page
    .getByRole('complementary', { name: 'Bill' })
    .getByRole('button', { name: 'Pay ₹39' })
    .click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await page
    .getByRole('dialog', { name: 'Bill paid' })
    .getByRole('button', { name: 'New bill' })
    .click();

  // ₹450 out for milk: an expense, which also lands in Expenses.
  await page.getByRole('button', { name: 'Cash drawer' }).click();
  const drawer = page.getByRole('dialog', { name: 'Cash drawer' });
  await expect(drawer).toContainText('₹2,039');
  await drawer.getByRole('button', { name: 'Cash out' }).click();
  const out = page.getByRole('dialog', { name: 'Cash out' });
  await out
    .getByRole('group', { name: 'Cash out amount' })
    .getByRole('button', { name: '4' })
    .click();
  await out
    .getByRole('group', { name: 'Cash out amount' })
    .getByRole('button', { name: '5' })
    .click();
  await out
    .getByRole('group', { name: 'Cash out amount' })
    .getByRole('button', { name: '0', exact: true })
    .click();
  await expect(out.getByRole('radio', { name: 'Expense' })).toBeChecked();
  await out.getByRole('button', { name: 'Milk & dairy' }).click();
  await out.getByLabel('Paid to, or a note (optional)').fill(reason);
  await out.getByRole('button', { name: 'Note cash out · ₹450' }).click();
  await expect(drawer).toContainText('₹1,589');
  await expect(drawer).toContainText(`Milk & dairy · ${reason}`);
  await page.screenshot({ path: shot('drawer', info.project.name) });

  // Close: ₹1,580 counted note by note, so ₹9 short; no UPI came in, the card machine isn't checked.
  // Close the day straight from the top bar: the day never closes by the clock.
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(drawer).toBeHidden();
  await page.getByRole('banner').getByRole('button', { name: 'Close the day' }).click();
  const closing = page.getByRole('dialog', { name: 'Close the day' });
  await closing.getByLabel('₹500 count').fill('3');
  await closing.getByLabel('₹50 count').fill('1');
  await closing.getByRole('button', { name: 'One more ₹10', exact: true }).click();
  await closing.getByRole('button', { name: 'One more ₹10', exact: true }).click();
  await closing.getByRole('button', { name: 'One more ₹10', exact: true }).click();
  await closing.getByLabel('UPI received').fill('0');
  const check = closing.getByRole('table', { name: 'POS against actual' });
  await expect(check.getByRole('row', { name: /^Cash/ })).toContainText('₹9 short');
  await expect(check.getByRole('row', { name: /^UPI/ })).toContainText('Matches');
  await expect(check.getByRole('row', { name: /^Card/ })).toContainText('Not checked');
  await expect(check.getByRole('row', { name: /^Final/ })).toContainText('₹9 short');
  await page.screenshot({ path: shot('close-day', info.project.name) });
  await closing.getByLabel('Note for the owner (optional)').fill('Gave change from my pocket');
  await closing.getByRole('button', { name: 'Close the day' }).click();

  await expect(page.getByRole('heading', { name: 'Day closed' })).toBeVisible();
  await expect(page.getByText('Counted: ₹500 × 3 · ₹50 × 1 · ₹10 × 3')).toBeVisible();
  await page.screenshot({ path: shot('day-closed', info.project.name) });
  await page.getByRole('button', { name: 'Done' }).click();
  // The next day offers what was counted as the opening cash.
  await expect(page.getByRole('button', { name: 'Same as last close · ₹1,580' })).toBeVisible();
  // Each note is checked against what the last close left.
  const opening = page.getByRole('group', { name: 'Opening cash, note by note' });
  await expect(opening).toContainText('Last close 3');
  await page.getByLabel('₹500 count').fill('2');
  await expect(opening).toContainText('Last close 3 · 1 short');
  await expect(
    page.getByRole('status').filter({ hasText: 'Not what last close left' }),
  ).toBeVisible();
  await page.getByLabel('₹500 count').fill('3');
  await page.getByLabel('₹50 count').fill('1');
  await page.getByLabel('₹10 count').fill('3');
  await expect(page.getByText('Matches last close, note for note')).toBeVisible();
  await page.screenshot({ path: shot('start-day-check', info.project.name) });

  // The owner, on a laptop: today's page in the log book, once the tablet has synced.
  const laptopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const laptop = await laptopContext.newPage();
  await ownerSignIn(laptop);
  // The outlet should open at 4 am, so today's opening is late whenever this runs.
  const setTimes = async (opens: string, closes: string) => {
    await laptop.getByRole('button', { name: 'Details of Arera Colony' }).click();
    const details = laptop.getByRole('dialog', { name: 'Arera Colony' });
    await details.getByLabel('Opens at').fill(opens);
    await details.getByLabel('Closes at').fill(closes);
    await details.getByRole('button', { name: 'Save' }).click();
    await expect(details).toBeHidden();
  };
  await setTimes('04:00', '23:00');
  await laptop.getByRole('link', { name: /^Log book/ }).click();
  const entry = laptop.getByRole('region', { name: /^T\d+ / }).filter({ hasText: reason });
  await expect(async () => {
    await laptop.reload();
    await expect(entry).toContainText('Counted', { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(entry).toContainText('₹9 short');
  await expect(entry).toContainText('Gave change from my pocket');
  await expect(entry).toContainText('Priya Sharma');
  await expect(entry).toContainText('₹500 × 4');
  await expect(entry).toContainText('Not checked');
  await expect(laptop.getByLabel('Opening and closing')).toContainText(
    /Opened \d+:\d\d [ap]m by .+ · .*late \(opens 4:00 am\)/,
  );
  await laptop.screenshot({ path: shot('logbook', 'desktop'), fullPage: true });
  await laptop.goto('/home');
  await setTimes('', '');

  // The milk is in Expenses too, kept with the drawer.
  await laptop.goto('/expenses');
  await laptop.getByRole('tab', { name: 'Expenses' }).click();
  await expect(laptop.getByRole('button', { name: new RegExp(reason) })).toBeDisabled();
  await laptopContext.close();
});
