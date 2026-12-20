import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ownerSignIn, shot } from './helpers.ts';

// Needs the local stack with the demo seed; earlier specs have billed at Arera Colony today.

test('the owner reads reports by day, item and GST, and downloads a CSV', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'tablet', 'back office: phone and desktop');
  await ownerSignIn(page);
  await page.getByRole('link', { name: /^Reports/ }).click();
  await expect(page).toHaveURL(/\/reports$/);
  // The hub: every report in groups; a star keeps one at the top.
  await page.getByRole('button', { name: 'Star GST' }).click();
  await expect(
    page.getByRole('region', { name: 'Favourites' }).getByRole('link', { name: /^GST/ }),
  ).toBeVisible();
  await page.screenshot({ path: shot('reports-hub', info.project.name), fullPage: true });
  await page.getByRole('button', { name: 'Unstar GST' }).first().click();
  await page
    .getByRole('region', { name: 'Sales' })
    .getByRole('link', { name: /^Summary/ })
    .click();

  await page.getByRole('radio', { name: 'Today' }).click();
  const figures = page.getByRole('main');
  await expect(figures).toContainText('Sales');
  await expect(figures).toContainText('GST collected');

  // The one-page summary opens first.
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary.getByRole('region', { name: 'Sales', exact: true })).toContainText(
    'Average bill',
  );
  await expect(summary.getByRole('region', { name: 'How bills were paid' })).toContainText('Cash');
  await expect(summary.getByRole('region', { name: 'Expenses' })).toBeVisible();
  await page.screenshot({ path: shot('reports-summary', info.project.name), fullPage: true });

  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Sales by day' });
  const days = page.getByRole('table', { name: 'Sales by day' });
  await expect(days).toBeVisible();
  await expect(days).toContainText('Total');
  await page.screenshot({ path: shot('reports', info.project.name), fullPage: true });

  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Items' });
  await expect(page.getByRole('table', { name: 'Sales by item' })).toContainText('Net sales');

  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'GST' });
  await expect(page.getByRole('table', { name: 'GST by rate' })).toContainText('%');

  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Items' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('region', { name: 'Sales by item' })
      .getByRole('button', { name: 'CSV' })
      .click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^sales-by-item-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv.split('\r\n')[0]).toBe('﻿Item,Category,Qty,At menu price,Discounts,Net sales');
  expect(csv).toMatch(/\d+\.\d{2}/);
});

test('reports download as Excel: one table, or the whole report', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'downloads: one run on a laptop');
  await ownerSignIn(page);
  await page.getByRole('link', { name: /^Reports/ }).click();
  await page.getByRole('link', { name: /^Summary/ }).click();
  await page.getByRole('radio', { name: 'Today' }).click();

  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Counters' });
  await expect(page.getByRole('table', { name: 'Sales by counter' })).toContainText('Arera Colony');
  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Order types' });
  await expect(page.getByRole('table', { name: 'Sales by order type' })).toBeVisible();

  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Items' });
  const [one] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('region', { name: 'Sales by item' })
      .getByRole('button', { name: 'Excel' })
      .click(),
  ]);
  expect(one.suggestedFilename()).toMatch(/^sales-by-item-.*\.xlsx$/);
  const bytes = await readFile(await one.path());
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.toString('latin1')).toContain('xl/worksheets/sheet1.xml');

  const [whole] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Whole report in Excel' }).click(),
  ]);
  expect(whole.suggestedFilename()).toMatch(/^report-.*\.xlsx$/);
  const book = (await readFile(await whole.path())).toString('latin1');
  expect(book).toContain('<sheet name="Summary"');
  expect(book).toContain('<sheet name="Sales by item"');
  expect(book).toContain('<sheet name="Items taken off kitchen tickets"');
});
