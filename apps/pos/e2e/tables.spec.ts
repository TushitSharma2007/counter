import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay, noDrawer } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('the owner sets up tables and a discount; the counter seats, moves, joins and bills', async ({
  page,
  browser,
}, info) => {
  const project = info.project.name;
  test.skip(project === 'phone', 'Counter screens are tablet/PC screens here');
  test.slow();
  const run = String(Date.now()).slice(-5);
  const [a, b, c] = [`A${run}`, `B${run}`, `C${run}`];
  const preset = `College ${run}`;

  // The owner, on their own device: three tables at Arera Colony and a named discount.
  const ownerContext = await browser.newContext({ viewport: page.viewportSize() });
  const owner = await ownerContext.newPage();
  await ownerSignIn(owner);
  await owner.getByRole('link', { name: /^Tables/ }).click();
  const setup = owner.getByRole('dialog', { name: 'Tables' });
  await setup.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  await setup.getByLabel('Tables to add').fill(`${a}, ${b}, ${c}`);
  await setup.getByLabel('Area (optional)').fill('Garden');
  await setup.getByLabel('Seats').fill('4');
  await setup.getByRole('button', { name: 'Add 3 tables' }).click();
  await expect(setup.getByText(`Table ${c}`)).toBeVisible();
  await owner.screenshot({ path: shot('tables-setup', project) });
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: /^Menu/ }).click();
  await owner.getByRole('button', { name: 'Discounts' }).click();
  const discounts = owner.getByRole('dialog', { name: 'Discounts' });
  await discounts.getByLabel('Name').fill(preset);
  await discounts.getByLabel('Percent off').fill('10');
  await discounts.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(discounts.getByRole('button', { name: `Remove ${preset}` })).toBeVisible();

  // The counter: tap a free table, send to the kitchen.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  const bill = page.getByRole('complementary', { name: 'Bill' });
  const add = (item: string) => page.getByRole('button', { name: new RegExp(`^${item},`) }).click();
  const openMap = () => page.getByRole('button', { name: 'Tables', exact: true }).click();
  const map = page.getByRole('dialog', { name: 'Tables' });
  await openMap();
  await map.getByRole('button', { name: `Table ${a}, free` }).click();
  await expect(bill.getByPlaceholder('e.g. 4')).toHaveValue(a);
  await add('Veg Puff');
  // Shift from the bill before anything is sent: to C, and back to A.
  await bill.getByRole('button', { name: 'Shift table' }).click();
  await map.getByRole('button', { name: `Table ${c}, free` }).click();
  await expect(bill.getByPlaceholder('e.g. 4')).toHaveValue(c);
  await bill.getByRole('button', { name: 'Shift table' }).click();
  await map.getByRole('button', { name: `Table ${a}, free` }).click();
  await expect(bill.getByPlaceholder('e.g. 4')).toHaveValue(a);
  await bill.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText('KOT 1 sent', { exact: true })).toBeVisible();

  // Table B: two chais, kept on the table without a KOT.
  await openMap();
  await map.getByRole('button', { name: `Table ${b}, free` }).click();
  await add('Masala Chai');
  await add('Masala Chai');
  await bill.getByRole('button', { name: 'Hold' }).click();
  await openMap();
  await expect(map.getByRole('button', { name: new RegExp(`^Table ${a}, ₹39`) })).toBeVisible();
  await expect(map.getByRole('button', { name: new RegExp(`^Table ${b}, ₹98`) })).toBeVisible();
  await page.screenshot({ path: shot('tables-map', project) });

  // A moves to C, then joins B's bill.
  await map.getByRole('button', { name: 'Shift or join' }).click();
  await map.getByRole('button', { name: new RegExp(`^Table ${a}, ₹39`) }).click();
  await map.getByRole('button', { name: `Table ${c}, free` }).click();
  await expect(map.getByRole('button', { name: `Table ${a}, free` })).toBeVisible();
  await map.getByRole('button', { name: 'Shift or join' }).click();
  await map.getByRole('button', { name: new RegExp(`^Table ${c}, ₹39`) }).click();
  await map.getByRole('button', { name: new RegExp(`^Table ${b}, ₹98`) }).click();
  await page.screenshot({ path: shot('tables-join', project) });
  await map.getByRole('button', { name: 'Join the bills' }).click();
  await expect(map.getByRole('button', { name: `Table ${c}, free` })).toBeVisible();
  const joined = map.getByRole('button', { name: new RegExp(`^Table ${b}, ₹137`) });
  await expect(joined).toBeVisible();

  // Another counter at the outlet sees one busy table, and the ticket on it.
  await owner.goto('/home');
  await owner.getByRole('link', { name: /Arera Colony.*Bill here/s }).click();
  await noDrawer(owner);
  await owner.getByRole('button', { name: 'Tables', exact: true }).click();
  const ownerMap = owner.getByRole('dialog', { name: 'Tables' });
  await expect(ownerMap.getByRole('button', { name: new RegExp(`^Table ${b}, ₹137`) })).toBeVisible(
    { timeout: 15_000 },
  );
  await expect(ownerMap.getByRole('button', { name: `Table ${a}, free` })).toBeVisible();

  // Open it, take the preset off (a cashier may give 10%), and pay: the table is free again.
  await joined.click();
  await expect(bill.getByRole('heading', { name: `Table ${b} · KOT 1` })).toBeVisible();
  await bill.getByRole('button', { name: 'Discount' }).click();
  const discount = page.getByRole('dialog', { name: 'Discount on the bill' });
  await discount.getByRole('button', { name: new RegExp(preset) }).click();
  await page.screenshot({ path: shot('discount-presets', project) });
  await discount.getByRole('button', { name: 'Take ₹13.70 off' }).click();
  await expect(bill).toContainText(`Discount (${preset})`);
  // The party shifts to table A, straight from the bill.
  await bill.getByRole('button', { name: 'Shift table' }).click();
  await expect(map).toContainText(`Shift Table ${b}`);
  await page.screenshot({ path: shot('tables-shift', project) });
  await map.getByRole('button', { name: `Table ${a}, free` }).click();
  await expect(page.getByText(`Table ${b} moved to Table ${a}`, { exact: true })).toBeVisible();
  await expect(map).toBeHidden();
  await expect(bill.getByPlaceholder('e.g. 4')).toHaveValue(a);
  await bill.getByRole('button', { name: 'Pay ₹123' }).click();
  await page.getByRole('button', { name: 'Bill paid' }).click();
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid).toContainText(`Table ${a}`);
  await paid.getByRole('button', { name: 'New bill' }).click();
  await openMap();
  await expect(map.getByRole('button', { name: `Table ${a}, free` })).toBeVisible();
  await expect(map.getByRole('button', { name: `Table ${b}, free` })).toBeVisible();

  // Tidy up, so the next run starts with a clean map.
  await owner.goto('/home');
  await owner.getByRole('link', { name: /^Tables/ }).click();
  await setup.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  for (const name of [a, b, c]) {
    await setup.getByRole('button', { name: `Remove table ${name}` }).click();
    await expect(setup.getByText(`Table ${name}`)).toBeHidden();
  }
  await owner.goto('/menu');
  await owner.getByRole('button', { name: 'Discounts' }).click();
  await discounts.getByRole('button', { name: `Remove ${preset}` }).click();
  await expect(discounts.getByText(preset)).toBeHidden();
  await ownerContext.close();
});

test('the top bar fits with every button on, on every width', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run, across widths');
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  for (const width of [360, 768, 1024, 1280, 1440, 1536, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const name = await page.getByText('Counter', { exact: true }).first().boundingBox();
    const search = await page.getByPlaceholder('Search item or code').boundingBox();
    const lock = await page.getByRole('button', { name: 'Lock' }).boundingBox();
    expect(name && search && lock, `at ${String(width)}`).toBeTruthy();
    if (!name || !search || !lock) return;
    // On one row, or the search box on its own row below.
    const clear = name.x + name.width <= search.x || name.y + name.height <= search.y;
    expect(clear, `name and search at ${String(width)}`).toBe(true);
    expect(search.width, `search at ${String(width)}`).toBeGreaterThan(90);
    expect(lock.x + lock.width, `lock at ${String(width)}`).toBeLessThanOrEqual(width);
    await page.screenshot({ path: shot(`topbar-${String(width)}`, info.project.name) });
  }
});
