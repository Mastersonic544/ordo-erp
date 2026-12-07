import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:process.env.ORDO_BROWSER==='chromium'?undefined:'msedge',timeout:15000});
try {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Sign in'}).waitFor();
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  const manifest=await page.locator('link[rel=manifest]').getAttribute('href');
  assert.equal((await (await page.request.get(new URL(manifest,page.url()).href)).json()).display,'standalone');
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Sign in'}).waitFor();
  assert.equal(await page.evaluate(async()=>{const names=await caches.keys();return names.every(n=>n.startsWith('ordo-shell-'));}),true);
  console.log('Built PWA manifest, service worker control and offline sign-in shell verified.');
} finally {await browser.close();}


