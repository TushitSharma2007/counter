import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('a sale at the counter takes its recipe out of stock', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'tablet', 'one run: the owner on a laptop, a counter tablet');
  const beans = `Beans ${String(Date.now()).slice(-5)}`;

  const laptopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const laptop = await laptopContext.newPage();
  await ownerSignIn(laptop);
  await laptop.getByRole('link', { name: /^Inventory/ }).click();
  await expect(laptop).toHaveURL(/\/inventory$/);

  // A material, warned about below 1 kg.
  await laptop.getByRole('tab', { name: 'Materials' }).click();
  await laptop.getByRole('button', { name: 'Add material' }).click();
  const material = laptop.getByRole('dialog', { name: 'Add a material' });
  await material.getByLabel('Name').fill(beans);
  await material.getByRole('radio', { name: /Weight/ }).click();
  await material.getByLabel(/Warn when stock falls to/).fill('1');
  await material.getByRole('button', { name: 'Save' }).click();
  await expect(laptop.getByRole('table', { name: 'Materials' })).toContainText(beans);

  // An Espresso uses 18 g.
  await laptop.getByRole('tab', { name: 'Recipes & cost' }).click();
  await laptop.getByRole('button', { name: 'Espresso', exact: true }).click();
  const recipe = laptop.getByRole('dialog', { name: 'Recipe: Espresso' });
  await recipe.getByLabel('Material 1', { exact: true }).selectOption({ label: beans });
  await recipe.getByLabel('Qty (g)').fill('18');
  await recipe.getByRole('button', { name: 'Save recipe' }).click();
  await expect(recipe).toBeHidden();

  // Bought 2 kg for ₹2,400 at Arera Colony.
  await laptop.getByRole('button', { name: 'Purchase' }).click();
  const purchase = laptop.getByRole('dialog', { name: 'Record a purchase' });
  await purchase.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  await purchase.getByLabel('Material 1', { exact: true }).selectOption({ label: beans });
  await purchase.getByLabel('Qty (kg)').fill('2');
  await purchase.getByLabel('Amount').fill('2400');
  await purchase.getByRole('button', { name: 'Add ₹2,400 to stock' }).click();
  await expect(purchase).toBeHidden();
  await laptop.getByRole('tab', { name: /^Stock/ }).click();
  const row = laptop
    .getByRole('table', { name: 'Stock' })
    .getByRole('row', { name: new RegExp(beans) });
  await expect(row).toContainText('2 kg');
  await expect(row).toContainText('₹1,200/kg');

  // At the counter: one Espresso.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  await page.getByRole('button', { name: /^Espresso,/ }).click();
  await page
    .getByRole('complementary', { name: 'Bill' })
    .getByRole('button', { name: /^Pay / })
    .click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await page
    .getByRole('dialog', { name: 'Bill paid' })
    .getByRole('button', { name: 'New bill' })
    .click();
  await expect(page.getByRole('status').first()).toHaveText('Live', { timeout: 15_000 });

  // 2 kg − 18 g, once the bill has synced.
  await expect(async () => {
    await laptop.reload();
    await expect(row).toContainText('1.98 kg', { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await laptop.getByRole('tab', { name: 'Recipes & cost' }).click();
  await expect(
    laptop
      .getByRole('table', { name: 'Recipes' })
      .getByRole('row', { name: /^Espresso / })
      .first(),
  ).toContainText('₹21.60');
  // ₹99 includes 5% GST: ₹94.29 is the café's; ₹21.60 of that is 23%.
  const espresso = laptop
    .getByRole('table', { name: 'Recipes' })
    .getByRole('row', { name: /^Espresso / })
    .first();
  await expect(espresso).toContainText('₹94.29');
  await expect(espresso).toContainText('23%');
  await laptop.screenshot({ path: shot('inventory-recipes', 'desktop'), fullPage: true });

  // Profit by item: today's Espresso, with what its stock cost.
  await laptop.getByRole('tab', { name: 'Profit by item' }).click();
  await laptop.getByRole('radio', { name: 'Today' }).click();
  await expect(
    laptop.getByRole('table', { name: 'Profit by item' }).getByRole('row', { name: /^Espresso / }),
  ).toBeVisible();
  await expect(laptop.getByText('Gross profit')).toBeVisible();
  await laptop.screenshot({ path: shot('inventory-profit', 'desktop'), fullPage: true });

  // A count finds 1.5 kg: stock follows, and the history says why.
  await laptop.getByRole('button', { name: 'Count' }).click();
  const count = laptop.getByRole('dialog', { name: 'Stock count' });
  await count.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  await count.getByLabel('Material 1', { exact: true }).selectOption({ label: beans });
  await count.getByLabel('Qty (kg)').fill('1.5');
  await count.getByRole('button', { name: 'Save' }).click();
  await expect(count).toBeHidden();
  await laptop.getByRole('tab', { name: /^Stock/ }).click();
  await expect(row).toContainText('1.5 kg');
  await laptop.screenshot({ path: shot('inventory', 'desktop'), fullPage: true });
  await laptop.getByRole('tab', { name: 'History' }).click();
  await expect(laptop.getByRole('table', { name: 'Stock history' })).toContainText('Stock count');
  await expect(laptop.getByRole('table', { name: 'Stock history' })).toContainText('Sold');
  await laptopContext.close();
});
