import { expect, test } from '@playwright/test';
import { ownerSignIn, pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

test('cup closing: the owner marks a cup, the counter counts it and marks one wasted', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'tablet', 'one run: the owner on a laptop, a counter tablet');
  const cup = `Cup 350 ml ${String(Date.now()).slice(-5)}`;

  const laptopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const laptop = await laptopContext.newPage();
  await ownerSignIn(laptop);
  await laptop.getByRole('link', { name: /^Inventory/ }).click();
  await laptop.getByRole('tab', { name: 'Materials' }).click();
  await laptop.getByRole('button', { name: 'Add material' }).click();
  const material = laptop.getByRole('dialog', { name: 'Add a material' });
  await material.getByLabel('Name').fill(cup);
  await material.getByRole('radio', { name: 'Pieces' }).click();
  await material.getByRole('radio', { name: 'Yes, a cup' }).click();
  await expect(material).toContainText('Staff count cups at opening and closing');
  await material.getByRole('button', { name: 'Save' }).click();
  await expect(material).toBeHidden();
  await laptopContext.close();

  // At the counter: the opening count, without seeing what is expected first.
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  await page.getByRole('button', { name: 'Cups' }).click();
  const sheet = page.getByRole('dialog', { name: 'Cups' });
  await expect(sheet.getByRole('radio', { name: 'Opening count' })).toBeChecked();
  await expect(sheet).not.toContainText('expected');
  // Every size is counted (other cups from earlier runs are 0).
  for (const box of await sheet.getByRole('textbox').all()) await box.fill('0');
  await sheet.getByLabel(cup).fill('40');
  await page.screenshot({ path: shot('cups-count', 'tablet') });
  await sheet.getByRole('button', { name: 'Save opening count' }).click();
  // Nothing was in stock, so 40 is 40 extra.
  await expect(sheet.getByRole('listitem').filter({ hasText: cup })).toContainText('40 extra');

  // Two cups fell.
  await sheet.getByRole('radio', { name: 'Wasted cups' }).click();
  // Cups from earlier runs pile up and the list can shift as it refreshes: pick until it holds.
  await expect(async () => {
    await sheet.getByRole('radio', { name: cup }).click();
    await expect(sheet.getByRole('radio', { name: cup })).toBeChecked({ timeout: 500 });
  }).toPass();
  await sheet.getByLabel('How many').fill('2');
  await sheet.getByRole('button', { name: 'Fell or spilt' }).click();
  await page.screenshot({ path: shot('cups-wasted', 'tablet') });
  await sheet.getByRole('button', { name: 'Mark wasted' }).click();
  await expect(page.getByText(`2 × ${cup} marked wasted`, { exact: true })).toBeVisible();

  // Closing count: 38 left, as expected.
  await sheet.getByRole('radio', { name: 'Closing count' }).click();
  for (const box of await sheet.getByRole('textbox').all()) await box.fill('0');
  await sheet.getByLabel(cup).fill('38');
  await sheet.getByRole('button', { name: 'Save closing count' }).click();
  await expect(sheet.getByRole('listitem').filter({ hasText: cup })).toContainText('Matches');
  await page.screenshot({ path: shot('cups-closing', 'tablet') });
});
