import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('the owner reads yesterday’s snapshot card by card', async ({ page }, info) => {
  const project = info.project.name;
  await ownerSignIn(page);
  await page.getByRole('link', { name: /Daily snapshot/ }).click();
  await expect(page).toHaveURL(/\/snapshot$/);

  const cards = [
    ['Gross sales', 'gross'],
    ['Outlet performance', 'outlets'],
    ['Orders and average order', 'orders'],
    ['Customer numbers', 'customers'],
  ] as const;
  for (const [title, name] of cards) {
    const card = page.getByRole('region', { name: title });
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Skip' })).toBeVisible();
    await page.screenshot({ path: shot(`snapshot-${name}`, project), fullPage: true });
    await card.getByRole('button', { name: 'Next' }).click();
  }

  const end = page.getByRole('region', { name: 'All caught up' });
  await expect(end).toBeVisible();
  await end.getByRole('button', { name: 'Useful', exact: true }).click();
  await expect(page.getByText('Thanks, noted', { exact: true })).toBeVisible();
  await page.screenshot({ path: shot('snapshot-done', project) });

  // Skip goes straight to the end.
  await end.getByRole('button', { name: 'See it again' }).click();
  await page
    .getByRole('region', { name: 'Gross sales' })
    .getByRole('button', { name: 'Skip' })
    .click();
  await expect(end).toBeVisible();
  await end.getByRole('link', { name: 'Return to dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
