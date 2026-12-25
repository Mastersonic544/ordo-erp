// Photographs the real app for the guides. Start the emulators, "npm run seed", scripts/seed-dashboard-demo.mjs, scripts/seed-docs-demo.mjs and "npm run web" first.
// For the server picture, also start a new ORDO server: ORDO_PORT=8421 ORDO_DATA=<empty folder> node apps/server/dist/server.mjs
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const target=fileURLToPath(new URL('../public/media/docs/',import.meta.url));
mkdirSync(target,{recursive:true});
const only=process.argv.slice(2);
const browser=await chromium.launch({channel:'chrome',args:['--no-sandbox','--no-proxy-server']});
const painter=await browser.newPage();
async function save(page,name,options={}){
  if(only.length&&!only.includes(name))return;
  await page.mouse.move(2,2);await page.waitForTimeout(250);
  await keep(name,await page.screenshot(options));
}
async function keep(name,png){
  const data=await painter.evaluate(async source=>{
    const image=await createImageBitmap(await (await fetch(source)).blob());
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    canvas.getContext('2d').drawImage(image,0,0);
    return canvas.toDataURL('image/webp',.86);
  },'data:image/png;base64,'+png.toString('base64'));
  writeFileSync(target+name+'.webp',Buffer.from(data.split(',')[1],'base64'));
  console.log(name);
}
async function open(width,height,deviceScaleFactor=1.4){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor});
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:5173/');
  await page.locator('input[type=email]').fill('owner@ordo.test');
  await page.locator('input[type=password]').fill('Ordo-demo-2026');
  await page.locator('form button.primary').click();
  await page.locator('.tag.ok').first().waitFor();
  return {context,page,go:async(route,wait=1300)=>{await page.evaluate(path=>{location.hash='#/'+path;},route);await page.waitForTimeout(wait);}};
}
const scan=async(page,codes)=>{for(const code of codes){await page.evaluate(()=>document.activeElement.blur());await page.keyboard.type(code,{delay:5});await page.waitForTimeout(500);}await page.evaluate(()=>document.activeElement.blur());};
const {context,page,go}=await open(1360,820);
await page.getByRole('button',{name:'Monthly',exact:true}).click();await page.waitForTimeout(1500);await save(page,'home');
await go('sales',2000);await scan(page,['DEMO00003','DEMO00061','DEMO00077']);await save(page,'sales');
await page.locator('.checkout select').selectOption('card');await page.locator('.checkout input[inputmode=decimal]').last().fill('20');await page.locator('.card-terminal-start').click();await save(page,'card');
await page.locator('.card-terminal button').click();await page.locator('.checkout select').selectOption('cash');await page.locator('.checkout input[inputmode=decimal]').last().fill('');
for(const button of await page.locator('.basket-line').all()){void button;await page.locator('.basket-line').first().getByRole('button',{name:/^Remove/}).click();await page.waitForTimeout(200);}
await page.locator('.checkout input[inputmode=decimal]').last().fill('');await context.setOffline(true);await page.waitForFunction(()=>/Local/.test(document.querySelector('.tag').textContent));
for(let sale=0;sale<2;sale++){await scan(page,['DEMO00045']);await page.locator('.checkout-actions .primary').click();await page.waitForTimeout(500);}
await save(page,'offline');
await context.setOffline(false);await page.waitForFunction(()=>/Live/.test(document.querySelector('.tag').textContent),null,{timeout:60000});await save(page,'sync',{clip:{x:680,y:0,width:680,height:330}});
await page.locator('.sync-button').click();await page.locator('.sync-note').waitFor();await page.locator('.sync-note').waitFor({state:'detached'});
await go('stock');await save(page,'stock');
await go('stock/new');await save(page,'item');
await go('stock/import');await save(page,'import');
await go('inbox');await save(page,'inbox');
for(const route of ['delivery','suppliers','workers','history','customers','quotes'])  {await go(route,1700);await save(page,route);}
await go('finances',1800);await page.getByRole('button',{name:'Monthly',exact:true}).first().click().catch(()=>{});await page.waitForTimeout(1500);await save(page,'finances');
await go('stock/manufacturing',1700);await save(page,'manufacturing');
await go('barcode-studio');await save(page,'labels');
await go('bill-studio');await save(page,'bills');
await go('more');await page.locator('.sales-views, .view-cards, fieldset').first().scrollIntoViewIfNeeded();await save(page,'sales-views',{clip:{x:170,y:80,width:1190,height:560}});
await page.getByRole('heading',{name:'Danger zone'}).scrollIntoViewIfNeeded();await page.waitForTimeout(300);await save(page,'danger');
await context.close();
const phone=await open(390,800,2);
await phone.page.getByRole('button',{name:'Monthly',exact:true}).click();await phone.page.waitForTimeout(1500);const one=await phone.page.screenshot();
await phone.go('stock',1500);const two=await phone.page.screenshot();
const both=await browser.newPage({viewport:{width:900,height:860},deviceScaleFactor:1.6});
await both.setContent('<body style="margin:0;height:860px;display:flex;gap:40px;justify-content:center;align-items:center;background:#e4f3ed">'+[one,two].map(shot=>`<img style="width:380px;border-radius:26px;box-shadow:0 12px 40px #0003" src="data:image/png;base64,${shot.toString('base64')}">`).join(''));
await save(both,'phone');
const setup=await browser.newPage({viewport:{width:900,height:1010}});
await setup.goto('http://127.0.0.1:8421/setup').then(()=>save(setup,'server-setup')).catch(()=>console.log('server-setup skipped: no new server on port 8421'));
await browser.close();
