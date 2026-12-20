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

test('a batch made in-house uses its inputs and is costed from them', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'back office: one run on a laptop');
  const tag = String(Date.now()).slice(-5);
  const beans = `Brew beans ${tag}`;
  const brew = `Cold brew ${tag}`;
  await ownerSignIn(page);
  await page.getByRole('link', { name: /^Inventory/ }).click();
  await page.getByRole('tab', { name: 'Materials' }).click();

  // Beans, bought; cold brew, made here two litres at a time.
  await page.getByRole('button', { name: 'Add material' }).click();
  let material = page.getByRole('dialog', { name: 'Add a material' });
  await material.getByLabel('Name').fill(beans);
  await material.getByRole('radio', { name: /Weight/ }).click();
  await material.getByRole('button', { name: 'Save' }).click();
  await expect(material).toBeHidden();
  await page.getByRole('button', { name: 'Add material' }).click();
  material = page.getByRole('dialog', { name: 'Add a material' });
  await material.getByLabel('Name').fill(brew);
  await material.getByRole('radio', { name: /Volume/ }).click();
  await material.getByRole('radio', { name: 'Made here' }).click();
  await material.getByLabel('One batch makes (L)').fill('2');
  await material.getByRole('button', { name: 'Save' }).click();
  await expect(material).toBeHidden();
  const brewRow = page
    .getByRole('table', { name: 'Materials' })
    .getByRole('row', { name: new RegExp(brew) });
  await expect(brewRow).toContainText('Made here · 2 L a batch · no batch recipe');

  // 1 kg of beans for ₹1,200 at Arera Colony.
  await page.getByRole('button', { name: 'Purchase' }).click();
  const purchase = page.getByRole('dialog', { name: 'Record a purchase' });
  await purchase.getByLabel('Outlet').selectOption({ label: 'Arera Colony' });
  await purchase.getByLabel('Material 1', { exact: true }).selectOption({ label: beans });
  await purchase.getByLabel('Qty (kg)').fill('1');
  await purchase.getByLabel('Amount').fill('1200');
  await purchase.getByRole('button', { name: 'Add ₹1,200 to stock' }).click();
  await expect(purchase).toBeHidden();

  // One batch takes 200 g of beans: ₹240 for 2 L, ₹120 a litre.
  await brewRow.getByRole('button', { name: 'Batch recipe' }).click();
  const recipe = page.getByRole('dialog', { name: `Recipe: ${brew}` });
  await expect(
    recipe.getByLabel('Material 1', { exact: true }).locator('option', { hasText: brew }),
  ).toHaveCount(0);
  await recipe.getByLabel('Material 1', { exact: true }).selectOption({ label: beans });
  await recipe.getByLabel('Qty (g)').fill('200');
  await expect(recipe).toContainText('A batch costs ₹240.00');
  await expect(recipe).toContainText('₹120/L');
  await recipe.getByRole('button', { name: 'Save recipe' }).click();
  await expect(recipe).toBeHidden();
  await expect(brewRow).not.toContainText('no batch recipe');
  await expect(brewRow).toContainText('₹120/L');

  // Half a batch made at Arera Colony.
  await page.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: 'Arera Colony' });
  await page.getByRole('button', { name: 'Make a batch' }).click();
  const make = page.getByRole('dialog', { name: 'Make a batch' });
  await make.getByLabel('What was made').selectOption({ label: brew });
  await expect(make.getByLabel('How much (L)')).toHaveValue('2');
  await make.getByLabel('How much (L)').fill('1');
  await expect(make.getByRole('table', { name: 'What the batch uses' })).toContainText(
    `${beans}100 g1 kg`,
  );
  await expect(make).toContainText('Costs ₹120');
  await page.screenshot({ path: shot('inventory-batch', 'desktop'), fullPage: true });
  await make.getByRole('button', { name: 'Record batch' }).click();
  await expect(make).toBeHidden();
  await expect(page.getByText(`1 L of ${brew} made`).first()).toBeVisible();

  await page.getByRole('tab', { name: /^Stock/ }).click();
  const stock = page.getByRole('table', { name: 'Stock' });
  await expect(stock.getByRole('row', { name: new RegExp(brew) })).toContainText('1 L');
  await expect(stock.getByRole('row', { name: new RegExp(beans) })).toContainText('900 g');
  await page.getByRole('tab', { name: 'History' }).click();
  const history = page.getByRole('table', { name: 'Stock history' });
  await expect(history.getByRole('row', { name: new RegExp(brew) }).first()).toContainText('Made');
  await expect(history.getByRole('row', { name: new RegExp(beans) }).first()).toContainText(
    `Used in a batch · Made ${brew}`,
  );

  // Today's opening and closing: the beans bought and used, the batch made.
  await page.getByRole('tab', { name: 'Opening & closing' }).click();
  await page.getByRole('radio', { name: 'Today' }).click();
  const report = page.getByRole('table', { name: 'Opening and closing stock' });
  await expect(report.getByRole('columnheader', { name: 'Made' })).toBeVisible();
  await expect(report.getByRole('columnheader', { name: 'In batches' })).toBeVisible();
  const beansRow = report.getByRole('row', { name: new RegExp(beans) });
  await expect(beansRow).toContainText('1 kg');
  await expect(beansRow).toContainText('100 g');
  await expect(beansRow).toContainText('900 g');
  await expect(beansRow).toContainText('₹1,080');
  await expect(report.getByRole('row', { name: new RegExp(brew) })).toContainText('1 L');
  await page.screenshot({ path: shot('inventory-stock-report', 'desktop'), fullPage: true });
});

test('how to make: the owner writes it with the recipe, the kitchen reads it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'back office: one run on a laptop');
  const step = `Pull a double shot ${String(Date.now()).slice(-5)}`;
  await ownerSignIn(page);
  await page.getByRole('link', { name: /^Inventory/ }).click();
  await page.getByRole('tab', { name: 'Recipes & cost' }).click();
  await page.getByRole('button', { name: 'Espresso', exact: true }).click();
  let recipe = page.getByRole('dialog', { name: 'Recipe: Espresso' });
  await recipe.getByLabel('How to make').fill(`1. ${step}.\n2. Serve in a warm cup.`);
  await recipe.getByRole('button', { name: 'Save recipe' }).click();
  await expect(recipe).toBeHidden();
  await page.getByRole('button', { name: 'Espresso', exact: true }).click();
  recipe = page.getByRole('dialog', { name: 'Recipe: Espresso' });
  await expect(recipe.getByLabel('How to make')).toHaveValue(new RegExp(step));
  await page.keyboard.press('Escape');
  await expect(recipe).toBeHidden();

  // The live kitchen lists it.
  await page.getByRole('link', { name: /^(My outlets|Home)$/ }).click();
  await page
    .getByRole('link', { name: /^Kitchen live view/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'How to make', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'How to make' });
  await sheet.getByRole('button', { name: 'Espresso' }).click();
  await expect(sheet).toContainText(step);
  await expect(sheet).toContainText('Serve in a warm cup.');
  await page.screenshot({ path: shot('kitchen-how-to-make', 'desktop'), fullPage: true });
});
