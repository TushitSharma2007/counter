import { expect, test } from '@playwright/test';
import { noDrawer, ownerSignIn, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('the owner bills from their own phone at whichever outlet they are at', async ({
  page,
}, info) => {
  const project = info.project.name;
  await ownerSignIn(page);

  // Owners see every outlet.
  for (const name of ['Arera Colony', 'MP Nagar', 'New Market']) {
    await expect(
      page.getByRole('list', { name: 'Outlets' }).getByRole('link', { name: new RegExp(name) }),
    ).toBeVisible();
  }
  await page.screenshot({ path: shot('owner-outlets', project) });

  // At Arera Colony: the same billing screen, as the owner, with this phone's own counter code.
  await page
    .getByRole('list', { name: 'Outlets' })
    .getByRole('link', { name: /Arera Colony/ })
    .click();
  // A phone that only bills now and then keeps no cash drawer.
  await noDrawer(page);
  const banner = page.getByRole('banner');
  await expect(banner).toContainText(/Arera Colony · T\d+/);
  const areraCode = /Arera Colony · T\d+/.exec((await banner.textContent()) ?? '')?.[0] ?? '';

  if (project === 'phone') {
    await page.getByRole('button', { name: 'Add Veg Puff', exact: true }).click();
  } else {
    await page.getByRole('button', { name: /^Veg Puff,/ }).click();
  }
  await page.screenshot({ path: shot('owner-billing', project) });

  // Coming back to the same outlet keeps the same code.
  await page.getByRole('button', { name: 'Outlets' }).click();
  await expect(page.getByText('Last used')).toBeVisible();
  await page
    .getByRole('list', { name: 'Outlets' })
    .getByRole('link', { name: /Arera Colony/ })
    .click();
  await expect(banner).toContainText(areraCode);

  // Walk over to MP Nagar: billing there too, with its own code at that outlet.
  await page.getByRole('button', { name: 'Outlets' }).click();
  await page
    .getByRole('list', { name: 'Outlets' })
    .getByRole('link', { name: /MP Nagar/ })
    .click();
  await noDrawer(page);
  await expect(banner).toContainText(/MP Nagar · T\d+/);

  // This is the owner's phone, not a shared tablet: no PIN screen, straight back to their outlets.
  await page.goto('/pin');
  await expect(page).toHaveURL(/\/home$/);
});

test('an owner’s PC used as the counter keeps a cash drawer and closes the day', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the café’s counter PC');
  await ownerSignIn(page);
  await page
    .getByRole('list', { name: 'Outlets' })
    .getByRole('link', { name: /New Market/ })
    .click();
  const start = page.getByRole('heading', { name: 'Start the day' });
  const outlets = page.getByRole('button', { name: 'Outlets' });
  await expect(start.or(outlets).first()).toBeVisible();
  if (await start.isVisible()) await startDay(page);
  const closeDay = page.getByRole('banner').getByRole('button', { name: 'Close the day' });
  await expect(closeDay).toBeVisible();
  // The drawer reaches the server: nothing waits under Bills as refused.
  await page.getByRole('button', { name: 'Sync now' }).click();
  const refused = await page
    .getByLabel(/need attention/)
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  expect(refused, 'the server refused the drawer').toBe(false);
  await closeDay.click();
  await expect(page.getByRole('dialog', { name: 'Close the day' })).toBeVisible();
});
