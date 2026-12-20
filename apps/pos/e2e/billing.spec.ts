import { expect, test, type Page } from '@playwright/test';
import { pinIn, registerTablet, shot, startDay } from './helpers.ts';

// Needs the local stack with the demo seed: pnpm db:start (or db:reset).

const isPhone = (project: string) => project === 'phone';

async function add(page: Page, project: string, item: string) {
  if (isPhone(project))
    await page.getByRole('button', { name: `Add ${item}`, exact: true }).click();
  else await page.getByRole('button', { name: new RegExp(`^${item},`) }).click();
}

test('bill a takeaway order and take cash', async ({ page }, info) => {
  const project = info.project.name;
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  await expect(page.getByRole('button', { name: 'Lock' })).toBeVisible();
  await page.screenshot({ path: shot('billing-empty', project) });

  // Cold Coffee has sizes, so a tap asks which one.
  await add(page, project, 'Cold Coffee');
  const sizes = page.getByRole('dialog', { name: 'Cold Coffee' });
  await sizes.getByRole('radio', { name: /Large/ }).click();
  await sizes.getByRole('checkbox', { name: /Extra shot/ }).click();
  await sizes.getByRole('button', { name: /Add to bill · ₹229/ }).click();

  await add(page, project, 'Veg Puff');
  await add(page, project, 'Veg Puff');
  await add(page, project, 'Masala Chai');

  if (isPhone(project)) {
    await expect(page.getByRole('button', { name: /4 items/ })).toBeVisible();
    await page.getByRole('button', { name: /View bill/ }).click();
  } else {
    // Keyboard billing: "/" to search, type the code, Enter adds it.
    await page.keyboard.press('/');
    await page.keyboard.type('CHA');
    await page.keyboard.press('Enter');
  }

  const bill = page.getByRole('complementary', { name: 'Bill' }).last();
  await bill.getByRole('radio', { name: 'Takeaway' }).click();
  // 229 + 2 × 39 + 49 (+ 49 by keyboard on tablet/PC)
  const total = isPhone(project) ? '₹356' : '₹405';
  await expect(bill.getByRole('button', { name: `Pay ${total}` })).toBeVisible();
  await page.screenshot({ path: shot('billing-bill', project) });

  await bill.getByRole('button', { name: `Pay ${total}` }).click();
  const pay = page.getByRole('dialog', { name: 'Take payment' });
  await pay.getByRole('button', { name: '₹500' }).click();
  await expect(pay.getByText('Change to return')).toBeVisible();
  await page.screenshot({ path: shot('billing-pay', project) });
  await pay.getByRole('button', { name: 'Bill paid' }).click();

  // The bill is numbered on this device and the change is shown big.
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid).toContainText(/ARC-T\d+\/\d{4}\/000001/);
  await expect(paid.getByText('Change to return')).toBeVisible();
  await expect(paid).toContainText(/₹(144|95)/);
  await page.screenshot({ path: shot('billing-paid', project) });
  await paid.getByRole('button', { name: 'New bill' }).click();
  await expect(paid).toBeHidden();
});

test('Pay and every other bill button fit inside the bill at any screen width', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run goes through the widths itself');
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);
  // A five-figure bill: the widest Pay button a counter is likely to see.
  for (let i = 0; i < 60; i += 1) await page.getByRole('button', { name: /^Cold Brew,/ }).click();
  const bill = page.getByRole('complementary', { name: 'Bill' }).last();
  await expect(bill.getByRole('button', { name: 'Pay ₹11,940' })).toBeVisible();
  for (const width of [1920, 1536, 1440, 1280, 1024, 360]) {
    await page.setViewportSize({ width, height: 816 });
    if (width === 360) await page.getByRole('button', { name: /View bill/ }).click();
    await expect(bill.getByRole('button', { name: 'Pay ₹11,940' })).toBeInViewport({ ratio: 1 });
    for (const name of [/^Pay /, 'Hold', 'Discount', 'Print bill', 'Send KOT', 'KOT & Print']) {
      const button = bill.getByRole('button', { name });
      const box = await button.boundingBox();
      expect(box, `${String(name)} at ${String(width)}`).not.toBeNull();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      // Its label isn't cut off either.
      expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await page.screenshot({ path: shot(`bill-buttons-${String(width)}`, info.project.name) });
  }
});

test('the X on an item card takes every one of that item off the bill', async ({ page }, info) => {
  const project = info.project.name;
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  await add(page, project, 'Veg Puff');
  await add(page, project, 'Veg Puff');
  await add(page, project, 'Veg Puff');
  await add(page, project, 'Masala Chai');
  await page.screenshot({ path: shot('billing-remove-all-before', project) });

  await page.getByRole('button', { name: 'Remove all Veg Puff from the bill' }).click();
  await expect(
    page.getByRole('button', { name: 'Remove all Veg Puff from the bill' }),
  ).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Remove all Masala Chai from the bill' }),
  ).toBeVisible();

  if (isPhone(project)) await page.getByRole('button', { name: /View bill/ }).click();
  const bill = page.getByRole('complementary', { name: 'Bill' }).last();
  await expect(bill.getByRole('button', { name: 'Pay ₹49' })).toBeVisible();
});

test('with no change to hand back, Bill paid closes by itself; a tap on it keeps it open', async ({
  page,
}, info) => {
  const project = info.project.name;
  await registerTablet(page);
  await pinIn(page, 'Priya Sharma', '1357');
  await startDay(page);

  // Exact cash: nothing to hand back, so the next customer needs no tap here.
  await add(page, project, 'Masala Chai');
  if (isPhone(project)) await page.getByRole('button', { name: /View bill/ }).click();
  const bill = page.getByRole('complementary', { name: 'Bill' }).last();
  await bill.getByRole('button', { name: 'Pay ₹49' }).click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  const paid = page.getByRole('dialog', { name: 'Bill paid' });
  await expect(paid.getByRole('button', { name: 'New bill' })).toContainText(/\(\d\)/);
  await expect(paid.getByRole('switch', { name: 'Print every bill when paid' })).toBeVisible();
  await expect(paid).toBeHidden({ timeout: 10_000 });

  // A tap on the screen (here the paper width) keeps it open until New bill.
  await add(page, project, 'Masala Chai');
  if (isPhone(project)) await page.getByRole('button', { name: /View bill/ }).click();
  await bill.getByRole('button', { name: 'Pay ₹49' }).click();
  await page
    .getByRole('dialog', { name: 'Take payment' })
    .getByRole('button', { name: 'Bill paid' })
    .click();
  await paid.getByRole('radio', { name: '58 mm' }).click();
  await page.waitForTimeout(7_500);
  await expect(paid).toBeVisible();
  await paid.getByRole('button', { name: 'New bill' }).click();
  await expect(paid).toBeHidden();
});
