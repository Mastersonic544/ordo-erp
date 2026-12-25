// Captures sanitized ERP screenshots against the running demo emulators.
// Prerequisites: `npm run emulators` and `npm run seed` must be running,
// and the web app must be served at http://localhost:5173 (`npm run web`).
// Usage: node scripts/capture-screenshots.mjs
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://localhost:5173';
const OUT = path.resolve(fileURLToPath(new URL('../apps/site/public/media/', import.meta.url)));
const BUSINESS = 'atlas';
const EMAIL = 'owner@ordo.test';
const PASSWORD = 'Ordo-demo-2026';

async function capture(page, hash, filename, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle', timeout: 15000 });
  await page.waitForTimeout(1200);
  const shot = await page.screenshot({ fullPage: false });
  await writeFile(path.join(OUT, filename), shot);
  console.log(`✓ ${filename}`);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(BASE, { waitUntil: 'networkidle', timeout: 20000 });
await page.waitForTimeout(1000);

// Fill the sign-in form
await page.locator('input[autocomplete="organization"]').fill(BUSINESS);
await page.locator('input[type="email"]').fill(EMAIL);
await page.locator('input[type="password"]').fill(PASSWORD);
// The form button has no explicit type; it is the first button inside the form
await page.locator('form button').first().click();
// Wait for navigation away from sign-in
await page.waitForTimeout(3000);

console.log('Signed in. Current URL hash:', await page.evaluate(() => location.hash));

// Customers
await capture(page, 'customers', 'owner-customers-390.png');

// Quotes
await capture(page, 'quotes', 'owner-quotes-390.png');

// Finances
await capture(page, 'finances', 'owner-finances-390.png');

// Manufacturing route
await capture(page, 'stock/manufacturing', 'owner-manufacturing-390.png');

await browser.close();
console.log('\nAll screenshots written to apps/site/public/media/');
console.log('NOTE: Advanced features require the demo business to have advanced:true.');
console.log('Screens showing empty or gated states are marked as development placeholders.');
