// ORDO on the shop's own computer: serves the app, checks permissions, stores everything in one folder.
import {createServer} from 'node:http';
import {createHash,randomInt,randomUUID} from 'node:crypto';
import {readFileSync,existsSync,mkdirSync,statSync,writeFileSync} from 'node:fs';
import {join,extname,normalize,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {networkInterfaces} from 'node:os';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {openStore,plain,Refused} from './store.mjs';
import {Time} from './rules.mjs';
import {checkoutRequest} from './checkout.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const PORT=Number(process.env.ORDO_PORT)||8420;
const DATA=process.env.ORDO_DATA||join(here,'data');
const WEB=join(here,'web'),IMAGES=join(DATA,'images');
mkdirSync(IMAGES,{recursive:true});
// Pictures stay on this computer, so their address differs from the hosted version.
const rules=readFileSync(join(here,'firestore.rules'),'utf8').replace("'https://res.cloudinary.com/.*'","'/images/[a-f0-9]{32}[.](webp|jpeg)'");
const store=openStore(DATA,rules);
const {users}=store;

if(process.argv[2]==='reset-password'){
  const ask=createInterface({input:process.stdin,output:process.stdout});
  try{
    const email=(await ask.question('Email of the account: ')).trim();
    const password=await ask.question('New password (8 characters or more): ');
    const {uid}=store.userByEmail(email);
    users.change(uid,{password});
    console.log('Done. Sign in with the new password.');
  }catch(error){console.log(error.message);}
  ask.close();store.close();process.exit();
}

const setupCode=users.count()?'':String(randomInt(100000,1000000));
let setupTries=0;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp','.jpeg':'image/jpeg','.woff2':'font/woff2'};
const headers={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'self'"};
const answer=(res,status,body)=>{res.writeHead(status,{...headers,'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
async function read(req,max){
  const parts=[];
  let size=0;
  for await(const part of req){size+=part.length;if(size>max)throw new Refused('too-large','That is too large.');parts.push(part);}
  return Buffer.concat(parts);
}
const statusOf={'permission-denied':403,unauthenticated:401,aborted:409,'too-large':413,'auth/too-many-requests':429,internal:500};
const token=req=>/^Bearer (\S+)$/.exec(req.headers.authorization??'')?.[1];
function signedIn(req){
  const user=users.bySession(token(req));
  if(!user)throw new Refused('unauthenticated','Sign in to continue.');
  return user;
}
const member=(bid,uid)=>store.get(null,'businesses/'+bid+'/members/'+uid)?.data;
const goodId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
const ownsBusiness=(uid,bid)=>{const row=member(bid,uid);return row?.active===true&&row.role==='owner';};

const tries=new Map();
function slowDown(key,max){
  const now=Date.now(),recent=(tries.get(key)??[]).filter(at=>at>now-15*60_000);
  if(recent.length>=max)throw new Refused('auth/too-many-requests','Too many attempts. Wait 15 minutes and try again.');
  recent.push(now);tries.set(key,recent);
  if(tries.size>5000)tries.clear();
}
const clients=new Map();
const row=found=>found?[plain(found.data),found.version]:null;

// The hosted checkout handles long baskets. Here it reads and writes the local database.
const iso=value=>value instanceof Time?new Date(value.ms).toISOString():Array.isArray(value)?value.map(iso):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,item])=>[key,iso(item)])):value;
const decode=value=>'timestampValue' in value?{$time:Date.parse(value.timestampValue)}:'arrayValue' in value?(value.arrayValue.values??[]).map(decode):
  'mapValue' in value?fields(value.mapValue.fields??{}):'integerValue' in value?Number(value.integerValue):'nullValue' in value?null:Object.values(value)[0];
const fields=map=>Object.fromEntries(Object.entries(map).map(([key,value])=>[key,decode(value)]));
const short=name=>name.split('/documents/')[1].split('/').map(decodeURIComponent).join('/');
const localStore=uid=>({
  verifyUser:async()=>uid,
  batchGet:async names=>new Map(names.map(name=>{const found=store.get(null,short(name));return [name,found?{exists:true,data:iso(found.data),updateTime:String(found.version)}:{exists:false}];})),
  commit:async writes=>{
    try{
      store.commit(null,{reads:writes.map(write=>[short(write.update.name),Number(write.currentDocument?.updateTime??0)]),
        writes:writes.map(write=>({type:write.updateMask?'update':'set',path:short(write.update.name),data:fields(write.update.fields)}))});
    }catch(error){
      if(error.code==='aborted')throw Object.assign(Error('Stock or checkout changed. Retry the sale.'),{status:409});
      throw error;
    }
  },
});

const routes={
  'auth/sign-in':(req,body)=>{
    const email=String(body.email??'').trim().toLowerCase();
    slowDown('mail:'+email,10);
    slowDown('from:'+(req.headers['cf-connecting-ip']??req.socket.remoteAddress),40);
    const user=users.signIn(email,body.password);
    tries.delete('mail:'+email);
    return {...user,token:users.openSession(user.uid)};
  },
  'auth/sign-out':req=>{users.closeSession(token(req)??'');return {};},
  'auth/create':(req,body)=>{
    const {uid}=signedIn(req);
    if(!store.run(null,{path:'businesses'}).some(([path])=>ownsBusiness(uid,path.split('/')[1])))throw new Refused('permission-denied','Only the owner can add accounts.');
    const user=users.create(body.email,body.password);
    return {...user,token:users.openSession(user.uid)};
  },
  // Only undoes an account that never joined a business.
  'auth/delete':req=>{
    const {uid}=signedIn(req);
    if(store.run(null,{path:'businesses'}).some(([path])=>member(path.split('/')[1],uid)))throw new Refused('permission-denied');
    users.remove(uid);
    return {};
  },
  'db/get':(req,body)=>({row:row(store.get(signedIn(req).uid,body.path))}),
  'db/query':(req,body)=>({rows:store.run(signedIn(req).uid,body.query).map(([path,found])=>[path,...row(found)])}),
  'db/commit':(req,body)=>({version:store.commit(signedIn(req).uid,body)}),
  'db/watch':(req,body)=>{
    const {uid}=signedIn(req),client=clients.get(body.client);
    if(!client||client.uid!==uid)throw new Refused('no-client');
    if(client.watches.size>=200)throw new Refused('too-large');
    client.watches.get(body.id)?.();
    client.watches.set(body.id,()=>{});
    const stop=store.watch(uid,{doc:body.doc,query:body.query},change=>client.send({id:body.id,...change}),refused=>{client.watches.delete(body.id);client.send({id:body.id,refused});});
    if(client.watches.has(body.id))client.watches.set(body.id,stop);
    return {};
  },
  'db/unwatch':(req,body)=>{
    const client=clients.get(body.client);
    if(client?.uid===signedIn(req).uid){client.watches.get(body.id)?.();client.watches.delete(body.id);}
    return {};
  },
  'cashier-login':(req,body)=>{
    const {uid}=signedIn(req);
    if(!goodId(body.business)||!goodId(body.uid)||!ownsBusiness(uid,body.business)||member(body.business,body.uid)?.role!=='cashier')throw new Refused('permission-denied','Access denied.');
    if(!body.email&&!body.password)throw new Refused('invalid-argument','Enter a new email or password.');
    users.change(body.uid,{email:body.email,password:body.password});
    if(body.email)store.commit(null,{writes:[{type:'update',path:'businesses/'+body.business+'/members/'+body.uid,data:{email:users.byId(body.uid).email}}]});
    return {updated:true};
  },
  setup:(_req,body)=>{
    if(users.count())throw new Refused('permission-denied','This server is already set up.');
    // The code is only shown on the server's own screen, so nobody else can claim a new server.
    if(++setupTries>20||String(body.code)!==setupCode)throw new Refused('permission-denied','The setup code is not right. It is shown in the ORDO Server window.');
    const text=(value,max)=>{const clean=String(value??'').trim();if(!clean||clean.length>max)throw new Refused('invalid-argument','Fill in every field.');return clean;};
    const currency=text(body.currency,3).toUpperCase(),name=text(body.name,100),storeName=text(body.storeName,100),timezone=text(body.timezone,60);
    let exponent;
    try{exponent=new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;new Intl.DateTimeFormat('en',{timeZone:timezone});}
    catch{throw new Refused('invalid-argument','Check the currency and the time zone.');}
    const user=users.create(body.email,body.password);
    store.commit(null,{writes:[
      {type:'set',path:'businesses/shop',data:{name,storeName,currency,exponent,timezone,advanced:body.advanced===true}},
      {type:'set',path:'businesses/shop/members/'+user.uid,data:{active:true,role:'owner',register:'01'}},
    ]});
    return {...user,token:users.openSession(user.uid)};
  },
};

async function api(req,res,route){
  if(req.method!=='POST')return answer(res,405,{error:'Method not allowed.'});
  // A page from another site must not be able to act here.
  const origin=req.headers.origin;
  if(origin&&new URL(origin).host!==req.headers.host)return answer(res,403,{error:'Access denied.'});
  if(route==='db/stream'){
    const {uid}=signedIn(req),id=randomUUID();
    res.writeHead(200,{...headers,'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
    const send=message=>res.write(JSON.stringify(message)+'\n');
    const beat=setInterval(()=>res.write('\n'),15000);
    clients.set(id,{uid,watches:new Map(),send});
    res.on('close',()=>{clearInterval(beat);clients.get(id)?.watches.forEach(stop=>stop());clients.delete(id);});
    return send({client:id});
  }
  if(route==='checkout'){
    const {uid}=signedIn(req);
    const request=new Request('http://'+req.headers.host+'/api/checkout',{method:'POST',body:await read(req,500_000)});
    const reply=await checkoutRequest(request,{store:localStore(uid)});
    return answer(res,reply.status,await reply.json());
  }
  if(route==='upload-image'){
    const {uid}=signedIn(req);
    const form=await new Response(await read(req,10_500_000),{headers:{'Content-Type':req.headers['content-type']??''}}).formData();
    const bid=form.get('bid'),file=form.get('file'),who=goodId(bid)?member(bid,uid):undefined;
    if(who?.active!==true||!(who.role==='owner'||who.job==='manager'))throw new Refused('permission-denied','Only owners and managers can upload item images.');
    const bytes=file instanceof Blob?Buffer.from(await file.arrayBuffer()):Buffer.alloc(0);
    const kind=bytes.subarray(0,4).toString('latin1')==='RIFF'&&bytes.subarray(8,12).toString('latin1')==='WEBP'?'webp':bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff?'jpeg':'';
    if(!kind)throw new Refused('invalid-argument','Choose a PNG, JPEG or WebP image.');
    const name=createHash('sha256').update(bytes).digest('hex').slice(0,32)+'.'+kind;
    if(!existsSync(join(IMAGES,name)))writeFileSync(join(IMAGES,name),bytes);
    return answer(res,200,{url:'/images/'+name});
  }
  const work=Object.hasOwn(routes,route)?routes[route]:undefined;
  if(!work)return answer(res,404,{error:'Not found.'});
  let body;
  try{body=JSON.parse((await read(req,5_000_000)).toString('utf8')||'{}');}catch(error){if(error instanceof Refused)throw error;return answer(res,400,{error:'The request was not understood.'});}
  answer(res,200,work(req,body));
}
function page(req,res,path){
  if(req.method!=='GET'&&req.method!=='HEAD')return answer(res,405,{error:'Method not allowed.'});
  if(!users.count()&&(path==='/'||path==='/index.html')){res.writeHead(302,{Location:'/setup'});return res.end();}
  if(path==='/setup'&&users.count()){res.writeHead(302,{Location:'/'});return res.end();}
  const picture=/^\/images\/([a-f0-9]{32}\.(?:webp|jpeg))$/.exec(path)?.[1];
  const file=picture?join(IMAGES,picture):join(WEB,normalize(path==='/'?'index.html':path==='/setup'?'setup.html':path));
  if((!picture&&!file.startsWith(WEB))||!existsSync(file)||!statSync(file).isFile()){res.writeHead(404,headers);return res.end('Not found');}
  const lasting=picture||path.startsWith('/assets/');
  res.writeHead(200,{...headers,'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':lasting?'public, max-age=31536000, immutable':'no-cache'});
  res.end(req.method==='HEAD'?undefined:readFileSync(file));
}
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://ordo').pathname);
    if(path.startsWith('/api/'))await api(req,res,path.slice(5));else page(req,res,path);
  }catch(error){
    const known=error instanceof Refused;
    if(!known)console.error(new Date().toISOString(),error.message);
    if(res.headersSent)return res.end();
    answer(res,known?statusOf[error.code]??400:500,{code:known?error.code:'internal',error:known?error.message:'The server could not complete this. Try again.'});
  }
});
server.on('error',error=>{
  console.log(error.code==='EADDRINUSE'?'ORDO Server is already running on this computer.':error.message);
  process.exit(1);
});
server.listen(PORT,()=>{
  const near=Object.values(networkInterfaces()).flat().filter(net=>net.family==='IPv4'&&!net.internal).map(net=>'http://'+net.address+':'+PORT);
  console.log('\n  ORDO Server is running.\n\n  On this computer:   http://localhost:'+PORT+(near.length?'\n  On other devices:   '+near.join('\n                      '):''));
  if(setupCode){
    const address='http://localhost:'+PORT+'/setup#'+setupCode;
    console.log('\n  First start: open '+address+'\n  Setup code:  '+setupCode);
    if(process.argv.includes('--open')){
      const [program,...first]=process.platform==='win32'?['rundll32','url.dll,FileProtocolHandler']:[process.platform==='darwin'?'open':'xdg-open'];
      spawn(program,[...first,address],{stdio:'ignore',detached:true}).on('error',()=>{}).unref();
    }
  }
  console.log('\n  Keep this window open while the shop is working.\n');
});
const backup=()=>{try{store.backup();}catch(error){console.error('Backup failed:',error.message);}};
if(users.count())backup();
setInterval(backup,3600_000).unref();
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.closeAllConnections();server.close();store.close();process.exit(0);});
