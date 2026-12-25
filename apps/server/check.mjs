// Starts the packed server in a temporary folder, sets it up, signs in, saves and reads a record, then removes everything.
import {spawn,execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const windows=process.platform==='win32';
const app=fileURLToPath(new URL('./dist-pack/ORDO Server '+(windows?'Windows':'Linux and Mac')+'/app/',import.meta.url));
const data=mkdtempSync(join(tmpdir(),'ordo-check-')),node=existsSync(join(app,'node.exe'))?join(app,'node.exe'):process.execPath;
if(windows)for(const script of ['install.ps1','go-online.ps1'])execFileSync('powershell',['-NoProfile','-Command',
  `$e=$null;[void][Management.Automation.Language.Parser]::ParseFile('${join(app,script)}',[ref]$null,[ref]$e);if($e){$e;exit 1}`],{stdio:'inherit'});
const server=spawn(node,['--disable-warning=ExperimentalWarning',join(app,'server.mjs')],{env:{...process.env,ORDO_PORT:'8431',ORDO_DATA:data}});
let text='';
server.stdout.on('data',part=>{text+=part;});server.stderr.on('data',part=>{text+=part;});
const call=async(route,body,token)=>{
  const reply=await fetch('http://127.0.0.1:8431/api/'+route,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  return [reply.status,await reply.json()];
};
let failed=0;
const expect=(name,good)=>{console.log((good?'ok   ':'FAIL ')+name);if(!good)failed++;};
try{
  for(let i=0;i<60&&!text.includes('Setup code');i++)await new Promise(resume=>setTimeout(resume,250));
  const code=/code:\s+(\d{6})/.exec(text)?.[1];
  expect('server starts',!!code);
  const password=crypto.randomUUID(),setup={name:'Check',storeName:'Main',currency:'TND',timezone:'Africa/Tunis',email:'check@shop.test',password};
  expect('a wrong setup code is refused',(await call('setup',{...setup,code:'000000'}))[0]===403);
  const [made,owner]=await call('setup',{...setup,code});
  expect('setup',made===200);
  expect('setup works once',(await call('setup',{...setup,code}))[0]===403);
  expect('a wrong password is refused',(await call('auth/sign-in',{email:setup.email,password:'wrong-password'}))[0]===400);
  const [,session]=await call('auth/sign-in',{email:setup.email,password});
  expect('sign in',!!session.token);
  const shop='businesses/shop';
  expect('no sign-in, no data',(await call('db/get',{path:shop}))[0]===401);
  expect('the owner saves settings',(await call('db/commit',{writes:[{type:'update',path:shop,data:{name:'Changed'}}]},session.token))[0]===200);
  expect('and reads them back',(await call('db/get',{path:shop},session.token))[1].row[0].name==='Changed');
  expect('nobody can make themselves owner twice',(await call('db/commit',{writes:[{type:'update',path:shop+'/members/'+owner.uid,data:{register:'99'}}]},session.token))[0]===403);
  expect('the app page opens',(await (await fetch('http://127.0.0.1:8431/')).text()).includes('id="root"'));
  expect('files outside the app stay private',(await fetch('http://127.0.0.1:8431/..%2fserver.mjs')).status===404&&(await fetch('http://127.0.0.1:8431/%2e%2e%2fdata%2fordo.db')).status===404);
}catch(error){console.log(text);expect(error.message,false);}
server.kill();
await new Promise(resume=>server.exitCode!==null?resume():server.on('exit',resume));
rmSync(data,{recursive:true,force:true});
console.log(failed?'CHECK FAILED':'CHECK PASSED');
process.exit(failed?1:0);
