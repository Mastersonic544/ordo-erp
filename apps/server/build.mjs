// Gathers everything the shop's server needs into apps/server/dist.
import {execFileSync,execSync} from 'node:child_process';
import {copyFileSync,cpSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path=>fileURLToPath(new URL(path,import.meta.url));
rmSync(here('./dist'),{recursive:true,force:true});
execSync('npx vite build --config apps/server/vite.config.ts',{cwd:here('../..'),stdio:'inherit'});
for(const [from,to] of [['./server.mjs','server.mjs'],['./store.mjs','store.mjs'],['./rules.mjs','rules.mjs'],['../web/checkout-worker.mjs','checkout.mjs'],
  ['../../firebase/firestore.rules','firestore.rules'],['./setup.html','web/setup.html'],['./setup.css','web/setup.css'],['./setup.js','web/setup.js']])copyFileSync(here(from),here('./dist/'+to));
// The hosted version's cloud keys have no use here.
const checkout=here('./dist/checkout.mjs'),text=readFileSync(checkout,'utf8').replace(/^const (CLIENT_ID|CLIENT_SECRET) = .*$/gm,"const $1 = '';").replace(/ \|\| '(ordo-workspace-demo|AIza[^']+)'/g,'');
rmSync(checkout,{force:true});writeFileSync(checkout,text);

// "node apps/server/build.mjs --pack" also writes the downloads for the website. Run it on Windows to include Node.js itself.
if(process.argv.includes('--pack')){
  const downloads=here('../site/public/downloads'),stage=here('./dist-pack');
  mkdirSync(downloads,{recursive:true});
  const zip=(folder,name)=>{
    rmSync(join(downloads,name),{force:true});
    if(process.platform==='win32')execFileSync('tar',['-a','-c','-f',join(downloads,name),folder],{cwd:stage});
    else execFileSync('zip',['-qr',join(downloads,name),folder],{cwd:stage});
  };
  rmSync(stage,{recursive:true,force:true});
  for(const system of ['windows','linux']){
    const root=join(stage,'ORDO Server '+(system==='windows'?'Windows':'Linux and Mac')),app=join(root,'app');
    cpSync(here('./dist'),app,{recursive:true});
    if(system==='windows'){
      for(const name of readdirSync(here('./windows')))copyFileSync(join(here('./windows'),name),join(name.startsWith('Install')?root:app,name));
      copyFileSync(here('../desktop/src-tauri/icons/icon.ico'),join(app,'ordo.ico'));
      if(process.platform!=='win32'){console.log('Windows download skipped: build it on Windows so it includes node.exe.');continue;}
      copyFileSync(process.execPath,join(app,'node.exe'));
      writeFileSync(join(app,'NOTICE.txt'),'ORDO Server runs on Node.js '+process.version+', distributed under the MIT license: https://github.com/nodejs/node/blob/main/LICENSE\r\n');
      zip('ORDO Server Windows','ORDO-Server-Windows.zip');
    }else{
      copyFileSync(here('./linux/install.sh'),join(root,'install.sh'));
      zip('ORDO Server Linux and Mac','ORDO-Server-Linux-Mac.zip');
    }
  }
}
