import {adminAuth,changeAdminPin,provisionCustomer,validPin,verifyAdmin,websiteProject,websiteStore} from './firebase.mjs';
import {articles,groups,moved} from './articles.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const states=['new','contacted','qualified','approved','rejected','provisioned'];
const security={'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const noCache={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'};
const escaped=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text=(status,error)=>Response.json({error},{status,headers:noCache});
const json=(value,status=200)=>Response.json(value,{status,headers:noCache});
function html(title,content,status=200,privatePage=false) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${privatePage?'<meta name="robots" content="noindex,nofollow">':''}<title>${escaped(title)} · Ordo</title><link rel="icon" href="/media/ordo-mark.png"><link rel="stylesheet" href="/site.css"></head><body>${content}</body></html>`,{status,headers:{'Content-Type':'text/html; charset=utf-8',...(privatePage?noCache:{})}});
}
function redirect(location,cookie) {
  return new Response(null,{status:303,headers:{Location:location,...noCache,...(cookie?{'Set-Cookie':cookie}:{})}});
}
function sessionCookie(request,value,seconds) {
  return `ordo_admin=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${new URL(request.url).protocol==='https:'?'; Secure':''}`;
}
function sessionToken(request) {return request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith('ordo_admin='))?.slice(11);}
function rateLimit(env,request,scope){
  if(!env.REQUEST_LIMITER) return Promise.resolve(Boolean(env.WEBSITE_AUTH_EMULATOR));
  return env.REQUEST_LIMITER.limit({key:`${scope}:${request.headers.get('CF-Connecting-IP')||'unknown'}`}).then(result=>result.success);
}
async function body(request) {
  const bytes=await request.arrayBuffer();
  if(bytes.byteLength>8192)throw Error('Request too large.');
  const input=new TextDecoder().decode(bytes);
  if(request.headers.get('Content-Type')?.startsWith('application/json'))return JSON.parse(input);
  return Object.fromEntries(new URLSearchParams(input));
}
function sameOrigin(request){return request.headers.get('Origin')===new URL(request.url).origin;}
async function challenge(env,token,request){
  if(env.WEBSITE_AUTH_EMULATOR&&!env.TURNSTILE_SECRET)return true;
  if(!env.TURNSTILE_SECRET||typeof token!=='string'||!token)return false;
  const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token}),signal:AbortSignal.timeout(8000)});
  if(!response.ok)return false;
  const result=await response.json();
  return result.success===true&&result.hostname===new URL(request.url).hostname;
}
function login(error='',status=200){
  return html('Administrator',`<main class="admin login"><a class="brand" href="/"><img src="/media/ordo-mark.png" alt="">Ordo</a><h1>Admin access</h1><p>Enter your six-digit admin PIN.</p><form class="admin-form" method="post" action="/admin/sign-in"><label>Admin PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="current-password" required autofocus></label><button class="main-cta">Sign in</button>${error?`<p class="message" role="alert">${escaped(error)}</p>`:''}</form></main>`,status,true);
}
function adminPage(title,content){
  return html(title,`<main class="admin"><a class="brand" href="/admin"><img src="/media/ordo-mark.png" alt="">Ordo Admin</a><nav><a href="/admin">Overview</a><a href="/admin/leads">Leads</a><a href="/admin/customers">Customers</a><a href="/admin/audit">Audit</a><a href="/admin/pin">Reset password</a><form method="post" action="/admin/logout"><button type="submit">Sign out</button></form></nav><h1>${escaped(title)}</h1>${content}</main>`,200,true);
}
function pinPage(message=''){
  return adminPage('Reset admin password',`<p>Your new PIN must contain exactly six numbers.</p>${message?`<p class="message" role="alert">${escaped(message)}</p>`:''}<form class="admin-form" method="post" action="/admin/pin"><label>Current PIN<input name="current" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="current-password" required></label><label>New PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="new-password" required></label><label>Confirm new PIN<input name="confirm" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="new-password" required></label><button class="main-cta">Reset PIN</button></form>`);
}
function matchesDate(record,from,to){return (!from||record.createdAt>=from)&&(!to||record.createdAt<=to+'T23:59:59.999Z');}
function dateFilters(url){return {from:url.searchParams.get('from')||'',to:url.searchParams.get('to')||''};}
async function overview(store,url){
  const {from,to}=dateFilters(url);
  const [events,allLeads]=await Promise.all([store.list('events'),store.list('leads')]);
  const selected=events.filter(record=>matchesDate(record,from,to));
  const leads=allLeads.filter(record=>matchesDate(record,from,to));
  const visits=selected.filter(e=>e.name==='visit').length;
  const unique=new Set(selected.filter(e=>e.name==='visit').map(e=>e.session)).size;
  const metrics=[['Visits',visits],['Unique tab sessions',unique],['CTA unlocks',selected.filter(e=>e.name==='unlock').length],['CTA clicks',selected.filter(e=>e.name==='cta_click').length],['Leads',leads.length],['Lead conversion',unique?(100*leads.length/unique).toFixed(1)+'%':'Unavailable']];
  return adminPage('Overview',`<form class="inline"><label>From<input type="date" name="from" value="${escaped(from)}"></label><label>To<input type="date" name="to" value="${escaped(to)}"></label><button>Apply</button></form><h2>Website activity</h2><p class="muted">A session is a random identifier stored in one browser tab.</p><div class="metrics">${metrics.map(([name,value])=>`<div>${escaped(name)}<strong>${escaped(value)}</strong></div>`).join('')}</div><h2>ERP usage</h2><p>Unavailable — ERP telemetry and authorized aggregate access have yet to be connected.</p>`);
}
async function leadList(store,url){
  const query=(url.searchParams.get('q')||'').toLowerCase();
  const state=url.searchParams.get('status')||'';
  const all=(await store.list('leads')).filter(row=>(!state||row.status===state)&&(!query||[row.name,row.email,row.phone,row.business].some(value=>String(value).toLowerCase().includes(query)))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  return adminPage('Leads',`<form class="inline"><label>Search<input name="q" value="${escaped(query)}" placeholder="Name, email, phone, business"></label><label>Status<select name="status"><option value="">All</option>${states.map(s=>`<option ${s===state?'selected':''}>${s}</option>`).join('')}</select></label><button>Filter</button></form><p>${all.length} access requests</p><div class="table-wrap"><table><thead><tr><th>Name</th><th>Business</th><th>Email</th><th>Phone</th><th>Status</th><th>Received</th></tr></thead><tbody>${all.map(row=>`<tr><td><a href="/admin/leads/${escaped(row.id)}">${escaped(row.name)}</a></td><td>${escaped(row.business)}</td><td>${escaped(row.email)}</td><td>${escaped(row.phone)}</td><td>${escaped(row.status)}</td><td>${escaped(row.createdAt)}</td></tr>`).join('')}</tbody></table></div>`);
}
async function leadDetail(store,id){
  const lead=await store.get('leads',id);
  if(!lead)return html('Lead not found','<main class="admin"><h1>Lead not found</h1><a href="/admin/leads">Back to leads</a></main>',404,true);
  return adminPage(lead.business,`<p>${escaped(lead.name)} · <a href="mailto:${escaped(lead.email)}">${escaped(lead.email)}</a> · <a href="tel:${escaped(lead.phone)}">${escaped(lead.phone)}</a></p><p>${escaped(lead.message)}</p><p>Received ${escaped(lead.createdAt)}. Consent recorded: ${lead.consent?'Yes':'No'}</p><form class="admin-form" method="post"><label>Status<select name="status">${states.filter(s=>s!=='provisioned'||lead.status==='provisioned').map(s=>`<option ${s===lead.status?'selected':''}>${s}</option>`).join('')}</select></label><label>Contact notes<textarea name="notes" maxlength="2000" rows="5">${escaped(lead.notes)}</textarea></label><button class="main-cta">Save changes</button></form>${lead.status==='approved'?`<h2>Create ERP customer</h2>${customerForm(lead)}`:lead.status==='provisioned'?`<p>Linked ERP business: ${escaped(lead.erpBusinessId)} · Account: ${escaped(lead.erpUid)}</p>`:'<p>Mark the paid lead as approved to create its ERP account.</p>'}`);
}
function customerForm(lead={}){
  return `<form class="admin-form" method="post" action="/admin/provision"><input type="hidden" name="id" value="${escaped(lead.id||crypto.randomUUID())}"><input type="hidden" name="lead" value="${escaped(lead.id||'')}"><label>Owner name<input name="name" maxlength="120" value="${escaped(lead.name)}" required></label><label>Owner email<input name="email" type="email" maxlength="254" value="${escaped(lead.email)}" required></label><label>Business name<input name="business" maxlength="120" value="${escaped(lead.business)}" required></label><label>Business ID<input name="businessId" pattern="[a-z0-9_-]{3,80}" maxlength="80" required></label><label>Store name<input name="storeName" maxlength="120" value="Main" required></label><label>Mode<select name="mode"><option value="regular">Regular</option><option value="advanced">Advanced</option></select></label><label class="consent"><input type="checkbox" name="confirm" value="yes" required> I confirm payment and approve creating this new owner and business in the ERP.</label><button class="main-cta">Create ERP account</button></form>`;
}
async function customers(store,env){
  const operations=(await store.list('operations')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  return adminPage('Customers',`<h2>New customer</h2>${env.ERP_FIREBASE_SERVICE_ACCOUNT||env.ERP_AUTH_EMULATOR?customerForm():'<p>ERP provisioning is awaiting its separate authorized connection.</p>'}<h2>Account operations</h2><div class="table-wrap"><table><thead><tr><th>Business</th><th>Email</th><th>Status</th><th>Business ID</th><th>Action</th></tr></thead><tbody>${operations.map(op=>`<tr><td>${escaped(op.business)}</td><td>${escaped(op.email)}</td><td>${escaped(op.state)} ${escaped(op.error||'')}</td><td>${escaped(op.businessId)}</td><td>${op.state!=='succeeded'?`<form method="post" action="/admin/provision"><input type="hidden" name="retry" value="${escaped(op.id)}"><button>Retry</button></form>`:'<span>Account created. Send the customer to the ERP sign-in reset flow.</span>'}</td></tr>`).join('')}</tbody></table></div>`);
}
async function provision(request,env,store,actor){
  if(!env.ERP_FIREBASE_SERVICE_ACCOUNT&&!env.ERP_AUTH_EMULATOR)return text(503,'ERP provisioning is unavailable.');
  const input=await body(request);
  const id=input.retry||input.id;
  if(!uuid.test(id))return text(400,'Invalid operation ID.');
  let operation=await store.get('operations',id);
  if(!operation){
    const keys=['name','email','business','businessId','storeName','mode','lead'];
    if(input.confirm!=='yes'||keys.some(key=>typeof input[key]!=='string'||input[key].length>254)||!input.name.trim()||!input.business.trim()||!input.storeName.trim()||!/^\S+@\S+\.\S+$/.test(input.email)||!/^[a-z0-9_-]{3,80}$/.test(input.businessId)||!['regular','advanced'].includes(input.mode))return text(400,'Enter valid account details and confirm provisioning.');
    if(input.lead){const lead=uuid.test(input.lead)?await store.get('leads',input.lead):null;if(lead?.status!=='approved'||lead.email.toLowerCase()!==input.email.toLowerCase())return text(400,'Lead must be approved and the email must match.');}
    const data=Object.fromEntries(keys.map(key=>[key,input[key].trim()]));data.email=data.email.toLowerCase();
    await store.create('operations',id,{...data,state:'pending',createdAt:new Date().toISOString(),actor});
    operation=await store.get('operations',id);
  }
  if(operation.state==='succeeded')return redirect('/admin/customers');
  if(operation.state==='running'&&Date.parse(operation.leaseUntil)>Date.now())return text(409,'This operation is already running.');
  if(!await store.patch('operations',id,{state:'running',leaseUntil:new Date(Date.now()+120000).toISOString(),error:''},operation.updateTime))return text(409,'This operation changed. Retry from Customers.');
  const lease=await store.get('operations',id);
  try{
    const result=await provisionCustomer(env,operation);
    if(operation.lead)await store.updateLead(operation.lead,{status:'provisioned',erpUid:result.uid,erpBusinessId:result.businessId,updatedAt:new Date().toISOString()},actor);
    await store.create('audit',id,{actor,action:'customer.provision',target:id,result:'succeeded',createdAt:new Date().toISOString()});
    await store.patch('operations',id,{state:'succeeded',erpUid:result.uid,finishedAt:new Date().toISOString()},lease.updateTime);
  }catch{
    await store.patch('operations',id,{state:'failed',error:'Account creation did not complete. Verify the details and retry.',finishedAt:new Date().toISOString()},lease.updateTime);
  }
  return redirect('/admin/customers');
}
async function audit(store){
  const records=(await store.list('audit')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  return adminPage('Audit',`<div class="table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Record</th><th>Result</th></tr></thead><tbody>${records.map(row=>`<tr><td>${escaped(row.createdAt)}</td><td>${escaped(row.actor)}</td><td>${escaped(row.action)}</td><td>${escaped(row.target)}</td><td>${escaped(row.result)}</td></tr>`).join('')}</tbody></table></div>`);
}
const leadFields=[['name',120],['email',254],['phone',40],['business',120],['message',1000]];
async function submitLead(request,env){
  if(!await rateLimit(env,request,'lead'))return text(429,'Try again later.');
  const input=await body(request);
  if(!uuid.test(input.id)||input.consent!==true||leadFields.some(([key,max])=>typeof input[key]!=='string'||input[key].length>max||(key!=='message'&&!input[key].trim()))||!/^\S+@\S+\.\S+$/.test(input.email)||!/^\+?[\d\s().-]{5,40}$/.test(input.phone))return text(400,'Enter valid contact details and consent.');
  if(!await challenge(env,input.token,request))return text(400,'Complete the verification and try again.');
  const store=await websiteStore(env);
  const record=Object.fromEntries(leadFields.map(([key])=>[key,input[key].trim()]));
  await store.create('leads',input.id,{...record,consent:true,status:'new',createdAt:new Date().toISOString(),notes:''});
  return json({received:true},201);
}
async function recordEvent(request,env){
  if(!await rateLimit(env,request,'event'))return text(429,'Try again later.');
  const input=await body(request);
  if(!['visit','unlock','cta_click'].includes(input.name)||!uuid.test(input.session))return text(400,'Invalid event.');
  const store=await websiteStore(env);
  await store.create('events',crypto.randomUUID(),{name:input.name,session:input.session,createdAt:new Date().toISOString()});
  return json({received:true},201);
}
async function handle(request,env){
  const url=new URL(request.url),path=url.pathname;
  if(!env.SITE_ORIGIN||url.origin!==env.SITE_ORIGIN)return text(403,'Host is not authorized.');
  if(!['GET','HEAD'].includes(request.method)&&!sameOrigin(request))return text(403,'Origin is not authorized.');
  if(path==='/api/config'&&request.method==='GET')return json({turnstileSiteKey:env.TURNSTILE_SITE_KEY||''});
  if(path==='/api/leads'&&request.method==='POST')return submitLead(request,env);
  if(path==='/api/events'&&request.method==='POST')return recordEvent(request,env);
  if(path.startsWith('/admin')||path.startsWith('/api/admin')){
    websiteProject(env);
    if(path==='/admin/sign-in'&&request.method==='POST'){
      if(!await rateLimit(env,request,'admin-login'))return login('Too many attempts. Try again later.',429);
      const {pin}=await body(request);
      if(!validPin(pin))return login('Enter exactly six digits.',400);
      const result=await adminAuth(env,'signInWithPassword',{email:env.ADMIN_EMAIL,password:pin,returnSecureToken:true});
      if(!result||!await verifyAdmin(env,result.idToken))return login('Incorrect PIN.',401);
      return redirect('/admin',sessionCookie(request,result.idToken,Math.min(Number(result.expiresIn)||3600,3600)));
    }
    const actor=await verifyAdmin(env,sessionToken(request));
    if(!actor)return (path==='/admin'||path==='/admin/')&&request.method==='GET'?login():path.startsWith('/api/')?text(401,'Sign in first.'):redirect('/admin');
    if(path==='/admin/logout'&&request.method==='POST')return redirect('/admin',sessionCookie(request,'',0));
    if(path==='/admin/pin'&&request.method==='GET')return pinPage();
    if(path==='/admin/pin'&&request.method==='POST'){
      if(!await rateLimit(env,request,'admin-pin'))return pinPage('Too many attempts. Try again later.');
      const {current,pin,confirm}=await body(request);
      if(!validPin(current)||!validPin(pin)||pin!==confirm)return pinPage('Enter matching new PINs of exactly six digits.');
      if(!await changeAdminPin(env,current,pin))return pinPage('The current PIN is incorrect or the update failed.');
      return redirect('/admin',sessionCookie(request,'',0));
    }
    const store=await websiteStore(env);
    if(path==='/admin/customers'&&request.method==='GET')return customers(store,env);
    if(path==='/admin/provision'&&request.method==='POST')return provision(request,env,store,actor);
    if((path==='/admin'||path==='/admin/')&&request.method==='GET')return overview(store,url);
    if(path==='/admin/leads'&&request.method==='GET')return leadList(store,url);
    if(path==='/admin/audit'&&request.method==='GET')return audit(store);
    const lead=path.match(/^\/admin\/leads\/([a-f0-9-]+)$/i);
    if(lead&&uuid.test(lead[1])){
      if(request.method==='GET')return leadDetail(store,lead[1]);
      if(request.method==='POST'){
        const input=await body(request);
        const existing=await store.get('leads',lead[1]);
        if(!existing||!states.includes(input.status)||(input.status==='provisioned'&&existing.status!=='provisioned')||typeof input.notes!=='string'||input.notes.length>2000)return text(400,'Invalid lead update.');
        await store.updateLead(lead[1],{status:input.status,notes:input.notes,updatedAt:new Date().toISOString()},actor);
        return redirect(path);
      }
    }
    return text(404,'Not found.');
  }
  if(path==='/terms'||path==='/policy')return env.ASSETS.fetch(request);
  if(path.startsWith('/docs/')){
    const slug=path.slice(6).replace(/\/$/,'');
    if(Object.hasOwn(moved,slug))return redirect('/docs/'+moved[slug]);
    const article=Object.hasOwn(articles,slug)?articles[slug]:undefined;
    const list=groups.map(([name,slugs])=>`<h2>${escaped(name)}</h2><ul>${slugs.map(key=>`<li><a href="/docs/${key}"${key===slug?' aria-current="page"':''}>${escaped(articles[key].title)}</a></li>`).join('')}</ul>`).join('');
    const page=(title,content,status=200)=>html(title,`<main class="docs"><details class="docs-list" open><summary>All guides</summary><nav aria-label="Guides"><a class="docs-home" href="/">← Ordo</a>${list}</nav></details><article class="article">${content}</article></main><script src="/docs.js"></script>`,status);
    if(!article)return page('Guide not found','<h1>Guide not found</h1><p>This guide does not exist. Choose another from the list.</p>',404);
    const lines=(tag,rows)=>`<${tag}>${rows.map(row=>`<li>${escaped(row)}</li>`).join('')}</${tag}>`;
    const figures=article.pictures.map(row=>`<figure><img src="/media/${escaped(row.image)}" alt="" loading="lazy"><figcaption>${escaped(row.caption)}</figcaption></figure>`);
    const order=groups.flatMap(([,slugs])=>slugs),next=order[order.indexOf(slug)+1];
    return page(article.title,`<h1>${escaped(article.title)}</h1><p class="article-purpose">${escaped(article.purpose)}</p>
      ${article.downloads?`<p class="article-downloads">${article.downloads.map(([label,file])=>`<a href="${escaped(file)}" download>${escaped(label)}</a>`).join('')}</p>`:''}
      ${figures[0]}<h2>Before you start</h2><p>${escaped(article.prerequisites)}</p><h2>Steps</h2>${lines('ol',article.steps)}${figures.slice(1).join('')}
      ${(article.sections??[]).map(([title,rows])=>`<h2>${escaped(title)}</h2>${lines('ol',rows)}`).join('')}
      <h2>Good to know</h2>${lines('ul',article.tips)}${next?`<p class="article-next"><a href="/docs/${next}">Next: ${escaped(articles[next].title)} →</a></p>`:''}`);
  }
  if(path.startsWith('/api/'))return text(404,'Not found.');
  return env.ASSETS.fetch(request);
}
export default {async fetch(request,env){
  let response;
  try{response=await handle(request,env);}catch{response=text(503,'Service temporarily unavailable.');}
  const headers=new Headers(response.headers);
  for(const [name,value] of Object.entries(security))headers.set(name,value);
  return new Response(response.body,{status:response.status,headers});
}};
