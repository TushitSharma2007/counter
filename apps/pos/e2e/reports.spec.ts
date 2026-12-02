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

  await page.getByRole('radio', { name: 'Today' }).click();
  const figures = page.getByRole('main');
  await expect(figures).toContainText('Sales');
  await expect(figures).toContainText('GST collected');

  const days = page.getByRole('table', { name: 'Sales by day' });
  await expect(days).toBeVisible();
  await expect(days).toContainText('Total');
  await page.screenshot({ path: shot('reports', info.project.name), fullPage: true });

  await page.getByRole('tab', { name: 'Items' }).click();
  await expect(page.getByRole('table', { name: 'Sales by item' })).toContainText('Net sales');

  await page.getByRole('tab', { name: 'GST' }).click();
  await expect(page.getByRole('table', { name: 'GST by rate' })).toContainText('%');

  await page.getByRole('tab', { name: 'Items' }).click();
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
