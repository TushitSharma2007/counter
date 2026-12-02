// Renders public/icon.svg and icon-maskable.svg to the PNG sizes the app, the installers and the
// stores need. Run after changing the icon: node scripts/render-icons.mjs public
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
const dir = process.argv[2];
const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon.svg', 'apple-touch-icon.png', 180],
  ['icon.svg', 'favicon-32.png', 32],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
  ['icon.svg', 'icon-256.png', 256],
  // Android launcher icons for the APK (apps/android).
  ...[['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]].map(
    ([d, px]) => ['icon.svg', `../../android/app/src/main/res/mipmap-${d}/ic_launcher.png`, px],
  ),
];
const browser = await chromium.launch();
for (const [src, out, size] of jobs) {
  mkdirSync(dirname(`${dir}/${out}`), { recursive: true });
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const svg = readFileSync(`${dir}/${src}`, 'utf8');
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: `${dir}/${out}`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
}
await browser.close();
console.log('rendered', jobs.length);
