import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('live outlets: status, lock an outlet (the counter stops), and every tab', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'tablet', 'the owner on a PC and on a phone');
  const project = info.project.name;
  await ownerSignIn(page);
  await page.getByRole('link', { name: /Live outlets/ }).click();
  await expect(page).toHaveURL(/\/live-outlets/);

  const card = page.getByRole('listitem', { name: 'New Market' });
  await expect(card).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Arera Colony' })).toBeVisible();
  await page.screenshot({ path: shot('live-status', project), fullPage: true });

  // Lock New Market with a note.
  await card.getByRole('button', { name: 'Lock outlet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Lock New Market?' });
  await dialog.getByLabel('Note for the staff (optional)').fill('Closed for the water leak');
  await dialog.getByRole('button', { name: 'Lock outlet' }).click();
  await expect(card.getByText('Locked', { exact: true })).toBeVisible();
  await expect(card).toContainText('Closed for the water leak');

  try {
    // The owner's own device at New Market can't bill.
    await page.goto('/home');
    await page
      .getByRole('list', { name: 'Outlets' })
      .getByRole('link', { name: /New Market/ })
      .first()
      .click();
    const locked = page.getByRole('region', { name: 'Outlet locked' });
    await expect(locked).toBeVisible({ timeout: 15_000 });
    await expect(locked).toContainText('Billing is locked at New Market');
    await expect(locked).toContainText('Closed for the water leak');
    await page.screenshot({ path: shot('counter-locked', project) });
  } finally {
    await page.goto('/live-outlets');
    const again = page.getByRole('listitem', { name: 'New Market' });
    await again.getByRole('button', { name: 'Unlock outlet' }).click();
    await page
      .getByRole('dialog', { name: 'Unlock New Market?' })
      .getByRole('button', { name: 'Unlock outlet' })
      .click();
    await expect(again.getByRole('button', { name: 'Lock outlet' })).toBeVisible();
  }

  for (const [tab, name, text] of [
    ['Live orders', 'live-orders', 'Running orders'],
    ['Sold out', 'live-sold-out', 'marked sold out'],
    ['Closing', 'live-closing', 'The last seven business days'],
    ['Approvals', 'live-approvals', 'wait here for the owner'],
    ['Activity', 'live-activity', 'Locked the outlet'],
  ] as const) {
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    await expect(page.getByRole('tabpanel')).toContainText(text);
    await page.screenshot({ path: shot(name, project), fullPage: true });
  }
});
