import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import worker from '../worker.mjs';

const origin='http://127.0.0.1:8789';
const directory=path.resolve(fileURLToPath(new URL('../public/',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.exe':'application/octet-stream','.apk':'application/vnd.android.package-archive'};
const assets={async fetch(request){
  const pathname=decodeURIComponent(new URL(request.url).pathname);
  let target=path.resolve(directory,'.'+pathname);
  if(target!==directory&&!target.startsWith(directory+path.sep))return new Response('Not found',{status:404});
  try{if((await stat(target)).isDirectory())target=path.join(target,'index.html');}
  catch{
    // Try adding .html extension for extensionless routes like /terms, /policy
    const withHtml=target+'.html';
    try{await stat(withHtml);target=withHtml;}catch{/* not found */}
  }
  try{return new Response(request.method==='HEAD'?null:await readFile(target),{headers:{'Content-Type':types[path.extname(target)]||'application/octet-stream'}});}
  catch{return new Response('Not found',{status:404});}
}};
const env={SITE_ORIGIN:origin,WEBSITE_FIREBASE_PROJECT_ID:'demo-ordo-website',ERP_FIREBASE_PROJECT_ID:'demo-ordo-erp-site-test',WEBSITE_AUTH_EMULATOR:'http://127.0.0.1:9199',WEBSITE_FIRESTORE_EMULATOR:'http://127.0.0.1:18180',ERP_AUTH_EMULATOR:'http://127.0.0.1:9299',ERP_FIRESTORE_EMULATOR:'http://127.0.0.1:18280',ADMIN_EMAIL:'admin@ordo.test',ADMIN_UID:'ordo-site-admin',ASSETS:assets};
createServer(async(req,res)=>{
  try{
    const request=new Request(origin+req.url,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:req,duplex:'half'})});
    const result=await worker.fetch(request,env);
    res.writeHead(result.status,Object.fromEntries(result.headers));
    if(result.body)for await (const chunk of result.body)res.write(chunk);
    res.end();
  }catch{res.writeHead(500);res.end('Request failed.');}
}).listen(8789,'127.0.0.1',()=>console.log(`Ordo website preview: ${origin}`));
