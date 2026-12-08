import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset). Locally neither Telegram
// nor email is switched on, so the test send reports that rather than sending.

test('the owner sets up the daily summary: the hour, an email, a preview and a test', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'tablet', 'The owner sets this up from a phone or a laptop');
  const address = `owner.${info.project.name}.${String(Date.now()).slice(-6)}@example.com`;

  await ownerSignIn(page);
  await page.getByRole('button', { name: /^Daily summary/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Daily summary' });
  await expect(sheet.getByLabel('Send it at')).toBeVisible();

  // Phone and laptop runs share the café, so each picks its own hour.
  const hour = info.project.name === 'phone' ? '8 am' : '9 am';
  // From the default first, so the change shows even if an earlier run left this hour.
  await sheet.getByLabel('Send it at').selectOption({ label: '11 pm · that day' });
  await sheet.getByLabel('Send it at').selectOption({ label: `${hour} · the day before` });
  await expect(page.getByText(`Daily summary at ${hour}`, { exact: true }).first()).toBeVisible();

  await expect(
    sheet.getByText('Telegram isn’t switched on yet. Email works meanwhile.'),
  ).toBeVisible();

  await sheet.getByLabel('Email address').fill('not-an-email');
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet.getByText('That doesn’t look like an email address')).toBeVisible();
  await sheet.getByLabel('Email address').fill(` ${address.toUpperCase()} `);
  await sheet.getByRole('button', { name: 'Add' }).click();
  const row = sheet.getByRole('listitem').filter({ hasText: address });
  await expect(row).toContainText('Nothing sent yet');

  await sheet.getByRole('button', { name: 'Preview today’s summary' }).click();
  await expect(sheet.getByText('So far today')).toBeVisible();
  await expect(sheet.getByText(/^Demo Coffee Co\. · /)).toBeVisible();
  await page.screenshot({ path: shot('daily-summary', info.project.name), fullPage: true });

  await sheet.getByRole('button', { name: 'Send a test now' }).click();
  await expect(page.getByText('Test not sent', { exact: true })).toBeVisible();
  await expect(
    page.getByText(new RegExp(`${address}: Email isn’t set up yet`)).first(),
  ).toBeVisible();

  await row.getByRole('button', { name: `Remove ${address}` }).click();
  await expect(row).toHaveCount(0);
  await sheet.getByLabel('Send it at').selectOption({ label: '11 pm · that day' });
});
