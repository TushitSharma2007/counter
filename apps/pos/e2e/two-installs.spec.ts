import { expect, test, type Page } from '@playwright/test';
import { ownerSignIn, shot, noDrawer } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

const code = async (page: Page) => {
  const banner = page.getByRole('banner');
  await expect(banner).toContainText(/Arera Colony · T\d+/);
  return /T\d+/.exec(
    /Arera Colony · T\d+/.exec((await banner.textContent()) ?? '')?.[0] ?? '',
  )?.[0];
};

async function billPuff(page: Page): Promise<string> {
  await page.getByRole('button', { name: /^Veg Puff,/ }).click();
  await page
    .getByRole('complementary', { name: 'Bill' })
    .getByRole('button', { name: 'Pay ₹39' })
    .click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  const number = /ARC-T\d+\/\d{4}\/\d{6}/.exec((await paid.textContent()) ?? '')?.[0] ?? '';
  await paid.getByRole('button', { name: 'New bill' }).click();
  return number;
}

test('one login on two computers never shares bill numbers, and a refused ticket can be fixed', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run is enough');
  const other = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  for (const p of [page, other]) {
    await ownerSignIn(p);
    await p
      .getByRole('list', { name: 'Outlets' })
      .getByRole('link', { name: /Arera Colony/ })
      .click();
    await noDrawer(p);
  }
  const [mine, theirs] = [await code(page), await code(other)];
  expect(mine).not.toBe(theirs);

  // Both bill at once: both reach the server.
  const numbers = await Promise.all([billPuff(page), billPuff(other)]);
  expect(numbers[0]).not.toBe(numbers[1]);
  for (const p of [page, other]) {
    await p.getByRole('button', { name: 'Bills', exact: true }).click();
    await expect(p.getByText('Synced').first()).toBeVisible({ timeout: 20_000 });
    await expect(p.getByRole('region', { name: 'Needs attention' })).toHaveCount(0);
    await p.keyboard.press('Escape');
  }

  // As an older version left it: a ticket refused because its number was taken.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('counter-outbox');
        open.onerror = () => {
          reject(new Error('no outbox'));
        };
        open.onsuccess = () => {
          const tx = open.result.transaction('runningOrders', 'readwrite');
          const store = tx.objectStore('runningOrders');
          const all = store.getAll();
          all.onsuccess = () => {
            const order = (all.result as { kots: { id: string }[] }[]).at(-1);
            const kot = order?.kots[0];
            if (!order || !kot) return;
            kot.id = crypto.randomUUID(); // a new ticket under a number already used
            store.put({ ...order, status: 'queued' });
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await page.getByRole('button', { name: /^Bills/ }).click();
  const stuck = page.getByRole('region', { name: 'Needs attention' });
  await expect(stuck).toContainText('Kitchen ticket KOT 1', { timeout: 20_000 });
  await expect(stuck).toContainText('already used on another phone or computer');
  await page.screenshot({ path: shot('sync-problem', info.project.name) });
  await stuck.getByRole('button', { name: 'Try again' }).click();
  await expect(stuck).toHaveCount(0, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByLabel(/need attention/)).toHaveCount(0);
});
