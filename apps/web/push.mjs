const identity = 'https://identitytoolkit.googleapis.com/v1';
const encode = new TextEncoder();
let cachedMonitor;
let vapidKey;
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const jwtPart = value => b64url(encode.encode(JSON.stringify(value)));
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const documents = env => 'https://firestore.googleapis.com/v1/projects/'+env.FIREBASE_PROJECT_ID+'/databases/(default)/documents/';
const lookup = (env,method,body) => fetch(identity+'/accounts:'+method+'?key='+env.FIREBASE_WEB_API_KEY,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
});

function pushEndpoint(value){
  if(typeof value!=='string'||value.length>1800)return undefined;
  let url;
  try{url=new URL(value);}catch{return undefined;}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash)return undefined;
  const valid=url.hostname==='fcm.googleapis.com'||url.hostname==='updates.push.services.mozilla.com'||
    url.hostname==='web.push.apple.com'||url.hostname.endsWith('.push.apple.com');
  return valid?url:undefined;
}

export async function pushRequest(request,env,sendAndroid){
  if(!env.PUSH_STATE||!env.PUSH_VAPID_PUBLIC)return json({error:'Background alerts are unavailable.'},503);
  if(new URL(request.url).pathname==='/api/push-key')return request.method==='GET'?json({key:env.PUSH_VAPID_PUBLIC}):json({},405);
  if(request.method!=='POST'&&request.method!=='DELETE')return json({},405);
  if(request.headers.get('Origin')!==new URL(request.url).origin)return json({},403);
  const authorization=request.headers.get('Authorization');
  if(!authorization?.startsWith('Bearer '))return json({},401);
  const identityReply=await lookup(env,'lookup',{idToken:authorization.slice(7)});
  if(!identityReply.ok)return json({},401);
  const uid=(await identityReply.json()).users?.[0]?.localId;
  if(!uid)return json({},401);
  const member=await fetch(documents(env)+'businesses/'+env.MANAGED_BUSINESS+'/members/'+encodeURIComponent(uid),{headers:{Authorization:authorization}});
  if(!member.ok)return json({},403);
  const role=(await member.json()).fields;
  if(role?.role?.stringValue!=='owner'||role.active?.booleanValue!==true)return json({},403);
  const text=await request.text();
  if(text.length>2200)return json({},400);
  const payload=JSON.parse(text);
  const native=typeof payload?.nativeToken==='string'&&/^[A-Za-z0-9_:-]{40,512}$/.test(payload.nativeToken)?payload.nativeToken:undefined;
  const endpoint=pushEndpoint(payload?.endpoint);
  const address=native??endpoint?.href;
  if(!address)return json({},400);
  const digest=b64url(await crypto.subtle.digest('SHA-256',encode.encode(address)));
  const key='subscription:'+uid+':'+digest;
  if(request.method==='DELETE')await env.PUSH_STATE.delete(key);
  else {
    if(native&&!(await sendAndroid(env,native,true)).ok)return json({error:'Android could not register notifications.'},502);
    await env.PUSH_STATE.put(key,JSON.stringify({native:!!native,address}));
  }
  return json({enabled:request.method==='POST'});
}

async function monitorToken(env){
  const now=Date.now();
  if(cachedMonitor?.expiry>now)return cachedMonitor.idToken;
  const credential=JSON.parse(env.PUSH_MONITOR);
  const result=await lookup(env,'signInWithPassword',{...credential,returnSecureToken:true});
  if(!result.ok)throw Error('Notification monitor sign-in failed.');
  const {idToken,expiresIn}=await result.json();
  cachedMonitor={idToken,expiry:now+Math.max(0,Number(expiresIn)-120)*1000};
  return idToken;
}

async function sendNotification(env,endpoint){
  vapidKey??=await crypto.subtle.importKey('jwk',JSON.parse(env.PUSH_VAPID_PRIVATE),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const unsigned=jwtPart({typ:'JWT',alg:'ES256'})+'.'+jwtPart({
    aud:endpoint.origin,sub:'https://ordo.ordo-workspace-demo.workers.dev/',exp:Math.floor(Date.now()/1000)+1800,
  });
  const signature=b64url(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},vapidKey,encode.encode(unsigned)));
  // An empty payload keeps customer and stock information out of push-provider logs and lock screens.
  return fetch(endpoint,{method:'POST',redirect:'error',headers:{
    Authorization:'vapid t='+unsigned+'.'+signature+', k='+env.PUSH_VAPID_PUBLIC,
    TTL:'300',Urgency:'normal',Topic:'ordo-activity',
  }});
}

export async function pushScheduled(env,now=Date.now(),sendAndroid){
  if(!env.PUSH_STATE)return;
  const {keys}=await env.PUSH_STATE.list({prefix:'subscription:',limit:100});
  if(!keys.length)return;
  const saved=await env.PUSH_STATE.get('sent-through');
  const floor=new Date(now-5*60_000).toISOString();
  const since=saved&&saved>floor?saved:floor;
  const token=await monitorToken(env);
  const query=await fetch(documents(env)+'businesses/'+env.MANAGED_BUSINESS+':runQuery',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({structuredQuery:{from:[{collectionId:'notifyEvents'}],where:{fieldFilter:{field:{fieldPath:'createdAt'},op:'GREATER_THAN',value:{timestampValue:since}}},
      orderBy:[{field:{fieldPath:'createdAt'},direction:'DESCENDING'}],limit:1}}),
  });
  if(!query.ok)throw Error('Notification monitor could not read activity.');
  const latest=(await query.json()).find(row=>row.document)?.document.fields.createdAt.timestampValue;
  if(!latest)return;
  const sent=await Promise.allSettled(keys.map(async ({name})=>{
    const stored=await env.PUSH_STATE.get(name);
    if(!stored)return;
    const subscription=stored.startsWith('{')?JSON.parse(stored):{address:stored};
    if(subscription.native){
      const reply=await sendAndroid(env,subscription.address);
      if(reply.status===404&&((await reply.json()).error?.details??[]).some(detail=>detail.errorCode==='UNREGISTERED'))
        await env.PUSH_STATE.delete(name);
      else if(!reply.ok)throw Error('Android push provider rejected the notification.');
      return;
    }
    const endpoint=pushEndpoint(subscription.address);
    if(!endpoint)return;
    const reply=await sendNotification(env,endpoint);
    if([404,410].includes(reply.status))await env.PUSH_STATE.delete(name);
    else if(!reply.ok)throw Error('Push provider rejected the notification.');
  }));
  if(sent.some(reply=>reply.status==='fulfilled'))await env.PUSH_STATE.put('sent-through',latest);
}
