// One-click local run (start-website.cmd): website first, then the demo databases the admin dashboard needs.
import {spawn,spawnSync} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const log=createWriteStream(root+'start-website.log');
const say=text=>{console.log(text);log.write(text+'\n');};
process.on('uncaughtException',error=>{say('ERROR '+(error.code==='EADDRINUSE'?'The website is already running in another window.':error.stack));setTimeout(()=>process.exit(1),200);});

say('Node '+process.version+' on '+process.platform);
await import('./dev.mjs');
say('Website: http://127.0.0.1:8789');
if(process.platform==='win32')spawn('cmd',['/c','start','','http://127.0.0.1:8789'],{stdio:'ignore'});

const java=spawnSync('java',['-version'],{encoding:'utf8'});
say('Java: '+(java.error?.message??java.stderr.trim().split('\n').find(line=>line.includes('version'))));
if(java.error)say('The admin dashboard needs Java 21 or newer. The website works without it.');

const answers=port=>fetch('http://127.0.0.1:'+port+'/',{signal:AbortSignal.timeout(2000)}).then(()=>true,()=>false);
// Started one at a time: together they claim the same helper port and the login service crashes.
async function databases(project,config,ports){
  say('Starting '+project+'…');
  const child=spawn(process.execPath,['node_modules/firebase-tools/lib/bin/firebase.js','emulators:start','--project',project,'--only','auth,firestore','--config',config],{cwd:root});
  let ended=false;
  child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
  child.on('exit',code=>{ended=true;say(project+' stopped (code '+code+').');});
  for(const port of ports)while(!await answers(port)){
    if(ended)throw Error(project+' could not start. Details are in start-website.log.');
    await new Promise(done=>setTimeout(done,1000));
  }
}
try{
  await databases('demo-ordo-website','apps/site/firebase.json',[9199,18180]);
  await import('./seed-admin.mjs');
  say('Admin dashboard ready: http://127.0.0.1:8789/admin');
  await databases('demo-ordo-erp-site-test','apps/site/firebase-erp-test.json',[9299,18280]);
  say('Everything is running. Close this window to stop.');
}catch(error){say('ERROR '+error.message);}
