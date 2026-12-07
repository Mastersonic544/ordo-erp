import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';

const screenshots=new URL('../docs/screenshots/',import.meta.url);
await mkdir(screenshots,{recursive:true});
const browser=await chromium.launch({channel:process.env.ORDO_BROWSER==='chromium'?undefined:'msedge',headless:true,timeout:15000});
const capture=async (page,name)=>page.screenshot({path:decodeURIComponent(screenshots.pathname.replace(/^\/(?=[A-Za-z]:)/,''))+name+'.png',fullPage:true,timeout:15000});
const check=async (page,selector)=>selector.waitFor({state:'visible',timeout:15000});
const password='Ordo-demo-2026';
const registerUrl=process.env.ORDO_REGISTER_URL??'http://127.0.0.1:5174/';
const ownerUrl=process.env.ORDO_OWNER_URL??'http://127.0.0.1:5173/';
async function signIn(page,url,account) {
  await page.goto(url,{waitUntil:"domcontentloaded",timeout:15000});
  await page.getByLabel('Email').fill(account+'@ordo.test');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await check(page,page.getByText('Live',{exact:true}));
}

try {
  const cashier=await browser.newPage({viewport:{width:1366,height:768},serviceWorkers:'block'});
  const owner=await browser.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:1,hasTouch:true,serviceWorkers:"block"});
  await cashier.goto(registerUrl,{waitUntil:"domcontentloaded",timeout:15000});
  await check(cashier,cashier.getByRole('heading',{name:'Sign in'}));
  await capture(cashier,'register-sign-in-1366');
  await owner.goto(ownerUrl,{waitUntil:"domcontentloaded",timeout:15000});
  await check(owner,owner.getByRole('heading',{name:'Sign in'}));
  await capture(owner,'owner-sign-in-390');
  await Promise.all([signIn(cashier,registerUrl,'cashier'),signIn(owner,ownerUrl,'owner')]);
  await cashier.keyboard.press('F2');
  await cashier.getByRole('searchbox').fill('6190000000012');
  await cashier.getByRole('searchbox').press('Enter');
  await check(cashier,cashier.getByRole('spinbutton',{name:'Quantity'}));
  await cashier.getByLabel('Payment method').selectOption('unpaid');
  await capture(cashier,'register-checkout-1366');
  for(const width of [1024,1920]){
    await cashier.setViewportSize({width,height:width===1024?600:900});
    const checkout=await cashier.getByRole('button',{name:'Finalize sale'}).boundingBox();
    const basket=await cashier.getByRole('spinbutton',{name:'Quantity'}).boundingBox();
    assert(checkout && checkout.y+checkout.height<=cashier.viewportSize().height);
    assert(basket && basket.y+basket.height<=cashier.viewportSize().height);
    assert(await cashier.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await capture(cashier,'register-checkout-'+width);
  }
  await owner.getByRole('button',{name:/^Inbox/}).click();
  const saleStart=performance.now();
  await cashier.getByRole('button',{name:'Finalize sale'}).click();
  await check(owner,owner.getByText('Low stock',{exact:true}));
  console.log('Checkout click to visible low-stock event: '+Math.round(performance.now()-saleStart)+' ms');
  await cashier.getByRole('button',{name:'Open receipt'}).click();
  await cashier.getByLabel('Reason').fill('Payment received at register after checkout');
  await cashier.getByRole('button',{name:'Request code'}).click();
  await owner.getByRole('navigation',{name:'Workspace'}).getByRole('button',{name:'Approvals',exact:true}).click();
  await owner.getByRole('button',{name:/Record cash payment.*pending/}).click();
  await capture(owner,'owner-approval-390');
  await owner.getByRole('button',{name:'Deny',exact:true}).click();
  await check(cashier,cashier.getByRole('heading',{name:/denied/}));
  await cashier.getByRole('button',{name:'History',exact:true}).click();
  await cashier.getByRole('button',{name:/Ground coffee.*Unpaid/}).click();
  await cashier.getByLabel('Reason').fill('Cash received and verified at the register');
  await cashier.getByRole('button',{name:'Request code'}).click();
  await owner.getByRole('navigation',{name:'Workspace'}).getByRole('button',{name:'Approvals',exact:true}).click();
  await owner.getByRole('button',{name:/Record cash payment.*pending/}).click();
  await owner.getByRole('button',{name:'Approve',exact:true}).click();
  const code=await owner.locator('.code').textContent({timeout:15000});
  await cashier.getByLabel('Approval code').fill(code);
  await cashier.getByRole('button',{name:'Record cash payment',exact:true}).click();
  await check(cashier,cashier.getByRole('heading',{name:/consumed/}));
  await owner.getByRole('button',{name:/^Inbox/}).click();
  await check(owner,owner.getByText('Low stock',{exact:true}));
  await capture(owner,'owner-inbox-390');
  await owner.getByRole('button',{name:'Stock',exact:true}).last().click();
  await capture(owner,'owner-stock-390');
  await owner.getByRole('button',{name:/Ground coffee/}).click();
  await owner.getByRole('button',{name:'Start physical count'}).click();
  await owner.getByLabel('Counted quantity').fill('7');
  await owner.getByLabel('Reason').fill('Verified on shelf and in back stock');
  await owner.getByRole('button',{name:'Review',exact:true}).click();
  await capture(owner,'owner-count-390');
  await owner.getByRole('button',{name:'Post adjustment'}).click();
  await check(owner,owner.getByText('Count posted.'));
  await owner.getByRole('button',{name:'Home',exact:true}).click();
  for(const width of [360,390,430]){
    await owner.setViewportSize({width,height:844});
    assert(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await capture(owner,'owner-home-'+width);
  }
  console.log('Cashier checkout, owner inbox and low-stock crossing, denial, approval, redemption and stock adjustment passed.');
} finally {await browser.close();}




