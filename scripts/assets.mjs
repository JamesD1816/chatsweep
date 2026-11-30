// npm run assets -> extension icons, store screenshots (1280x800), promo tile (440x280), 128px store icon
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const url = p => pathToFileURL(resolve(p)).href;
mkdirSync('src/icons', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();

const svg = readFileSync('store/src/icon.svg', 'utf8');
for (const s of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<style>body{margin:0}svg{width:${s}px;height:${s}px;display:block}</style>${svg}`);
  await page.screenshot({ path: `src/icons/${s}.png`, omitBackground: true });
}
await page.screenshot({ path: 'store/icon-128.png', omitBackground: true });

await page.setViewportSize({ width: 440, height: 280 });
await page.goto(url('store/src/promo.html'));
await page.screenshot({ path: 'store/promo-440x280.png' });

await page.setViewportSize({ width: 1280, height: 800 });
for (let i = 1; i <= 5; i++) {
  await page.goto(url('store/src/mockup.html') + '#' + i);
  await page.reload();
  await page.screenshot({ path: `store/screenshot-${i}.png` });
}
await browser.close();
console.log('assets done');
