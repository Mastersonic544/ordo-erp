// Runs the website's worker on Vercel. Vercel serves the files in public by itself, so only pages and forms reach this.
import worker from './worker.mjs';
const recent=new Map();
// Per server instance. Firebase also locks the admin account after repeated wrong PINs.
function limit({key}){
  const now=Date.now(),hits=(recent.get(key)??[]).filter(at=>at>now-60_000);
  hits.push(now);
  if(recent.size>5000)recent.clear();
  recent.set(key,hits);
  return Promise.resolve({success:hits.length<=(key.startsWith('admin')?5:30)});
}
export async function handle(request){
  const url=new URL(request.url),own=[process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL,process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean);
  const origin=own.includes(url.host)?url.origin:process.env.SITE_ORIGIN;
  const headers=new Headers(request.headers);
  headers.set('CF-Connecting-IP',request.headers.get('x-real-ip')??'unknown');
  const env={...process.env,SITE_ORIGIN:origin,REQUEST_LIMITER:{limit},ASSETS:{fetch:async()=>new Response('Not found',{status:404})}};
  // The practice databases only exist on a developer's computer.
  for(const name of Object.keys(env))if(name.endsWith('_EMULATOR'))delete env[name];
  return worker.fetch(new Request(url,{method:request.method,headers,...(['GET','HEAD'].includes(request.method)?{}:{body:await request.arrayBuffer()})}),env);
}
