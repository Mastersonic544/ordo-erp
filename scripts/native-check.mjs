import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const path = (relative)=>fileURLToPath(new URL(relative,import.meta.url));
const exe=path('../apps/desktop/src-tauri/target/debug/ordo-register.exe');
let port=9227;
let child,browser;
const appData=await mkdtemp(join(tmpdir(),'ordo-register-qa-'));
async function launch(){
  port++;
  const webViewProfile=await mkdtemp(join(tmpdir(),'ordo-webview-'));
  child=spawn(exe,[],{stdio:'ignore',windowsHide:true,env:{
    ...process.env,LOCALAPPDATA:appData,WEBVIEW2_USER_DATA_FOLDER:webViewProfile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port+' --remote-debugging-address=127.0.0.1'
  }});
  for(let tries=0;tries<100;tries++){
    if(child.exitCode!==null)throw Error('ORDO closed during startup.');
    try{
      const target=await (await fetch('http://127.0.0.1:'+port+'/json/version')).json();
      browser=await chromium.connectOverCDP(target.webSocketDebuggerUrl,{timeout:2000});
      break;
    }catch{await delay(250);}
  }
  if(!browser)throw Error('ORDO WebView2 did not start.');
  const context=browser.contexts()[0];
  const page=context.pages()[0]??await context.waitForEvent('page');
  await page.emulateMedia({reducedMotion:'reduce'});
  return page;
}
async function stop(){
  if(browser)await browser.close().catch(()=>{});
  if(child&&child.exitCode===null){
    const exited=new Promise(resolve=>child.once('exit',resolve));
    child.kill();await exited;
  }
  browser=undefined;child=undefined;
  await delay(1000);
}
async function login(page){
  await page.getByLabel('Email').fill('cashier2@ordo.test');
  await page.getByLabel('Password').fill('Ordo-demo-2026');
  await page.getByRole('button',{name:'Sign in',exact:true}).click({force:true});
  await page.getByText('Live',{exact:true}).waitFor();
}
try{
  const first=await launch();
  await first.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
  await login(first);
  for(const remove of await first.getByRole('button',{name:/^Remove /}).all())if(await remove.isVisible())await remove.click({force:true});
  await first.getByRole('button',{name:/Add Mint tea/}).click({force:true});
  await first.getByRole('button',{name:/Add Still water/}).click({force:true});
  await first.getByRole('spinbutton',{name:/Quantity for Still water/}).waitFor();
  await stop();
  const second=await launch();
  await login(second);
  assert.equal(await second.getByRole('spinbutton',{name:/Quantity for Mint tea/}).inputValue(),'1');
  assert.equal(await second.getByRole('spinbutton',{name:/Quantity for Still water/}).inputValue(),'1');
  await second.getByLabel('Payment method').selectOption('unpaid');
  await second.getByLabel('Customer name').fill('Demo customer');
  await second.getByRole('button',{name:'Finalize sale'}).click({force:true});
  await second.getByText(/Sale recorded/).waitFor();
  await second.getByRole('button',{name:'Open receipt'}).click({force:true});
  await second.getByRole('row',{name:/Mint tea/}).filter({visible:true}).waitFor();
  await second.getByRole('row',{name:/Still water/}).filter({visible:true}).waitFor();
  second.once('dialog',dialog=>void dialog.accept());
  await second.getByRole('button',{name:'Record cash payment'}).click({force:true});
  await second.getByText('Paid · Cash',{exact:true}).filter({visible:true}).waitFor();
  await second.emulateMedia({media:'print'});
  assert.equal(await second.locator('.receipt').isVisible(),true);
  assert.equal(await second.getByRole('button',{name:'Record cash payment'}).isVisible(),false);
  assert.match(await second.locator('.receipt').innerText(),/Mint tea[\s\S]*Still water/);
  console.log('Native Windows checkout, SQLite restart recovery, code-free cash collection and print layout passed.');
}finally{await stop();}
