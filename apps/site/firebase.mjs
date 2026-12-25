const encoder = new TextEncoder();
const identity = 'https://identitytoolkit.googleapis.com/v1';
const oauth = 'https://oauth2.googleapis.com/token';

export const validPin = value => typeof value === 'string' && /^[0-9]{6}$/.test(value);

export function websiteProject(env) {
  const id = env.WEBSITE_FIREBASE_PROJECT_ID;
  if (!id || !env.ERP_FIREBASE_PROJECT_ID || id === env.ERP_FIREBASE_PROJECT_ID) throw Error('Separate website and ERP projects are required.');
  return id;
}

function base64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}

export async function serviceToken(secret, project) {
  const credential = JSON.parse(secret);
  if (credential.project_id !== project) throw Error('Firebase service identity belongs to another project.');
  const now = Math.floor(Date.now()/1000);
  const privateKey = credential.private_key.replace(/-----[^-]+-----|\s/g,'');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(privateKey), c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const encode = value => base64(encoder.encode(JSON.stringify(value)));
  const unsigned = encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:credential.client_email,scope:'https://www.googleapis.com/auth/cloud-platform',aud:oauth,iat:now,exp:now+3600});
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(unsigned));
  const response = await fetch(oauth,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+base64(new Uint8Array(signature))}),signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('Firebase service authentication failed.');
  return (await response.json()).access_token;
}

function loopback(value) {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost'].includes(url.hostname)) throw Error('Emulators must use loopback.');
  return url.origin;
}

export async function adminAuth(env, method, body) {
  const project = websiteProject(env);
  const emulator = loopback(env.WEBSITE_AUTH_EMULATOR);
  if (emulator && !project.startsWith('demo-')) throw Error('Use a demo website project for emulators.');
  if (!emulator && !env.WEBSITE_FIREBASE_API_KEY) throw Error('Website Auth is unavailable.');
  const endpoint = emulator ? emulator+'/identitytoolkit.googleapis.com/v1' : identity;
  const response = await fetch(`${endpoint}/accounts:${method}?key=${encodeURIComponent(env.WEBSITE_FIREBASE_API_KEY||'demo-key')}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
  if (!response.ok) return null;
  return response.json();
}

export async function verifyAdmin(env, token) {
  if (!token || !env.ADMIN_UID || !env.ADMIN_EMAIL) return null;
  try {
    const part = token.split('.')[1].replaceAll('-','+').replaceAll('_','/');
    const claims = JSON.parse(atob(part));
    const project = websiteProject(env);
    if (claims.aud!==project || claims.iss!==`https://securetoken.google.com/${project}` || claims.sub!==env.ADMIN_UID || claims.exp<=Date.now()/1000) return null;
    const result = await adminAuth(env,'lookup',{idToken:token});
    const user = result?.users?.[0];
    if (user?.localId!==env.ADMIN_UID || user.email!==env.ADMIN_EMAIL || user.disabled || Number(user.validSince||0)>claims.auth_time) return null;
    return user.localId;
  } catch { return null; }
}

function encode(value) {
  if (typeof value==='boolean') return {booleanValue:value};
  if (typeof value==='number') return {integerValue:String(value)};
  return {stringValue:String(value)};
}
function fields(data) { return Object.fromEntries(Object.entries(data).map(([key,value])=>[key,encode(value)])); }
function decode(doc) {
  return {id:doc.name.split('/').pop(),updateTime:doc.updateTime,...Object.fromEntries(Object.entries(doc.fields||{}).map(([key,value])=>[key,value.stringValue??value.booleanValue??Number(value.integerValue)]))};
}

export async function websiteStore(env) {
  const project = websiteProject(env);
  const emulator = loopback(env.WEBSITE_FIRESTORE_EMULATOR);
  if (emulator && !project.startsWith('demo-')) throw Error('Use a demo website project for emulators.');
  const token = emulator?'owner':await serviceToken(env.WEBSITE_FIREBASE_SERVICE_ACCOUNT,project);
  const endpoint = `${emulator||'https://firestore.googleapis.com'}/v1/projects/${project}/databases/(default)/documents`;
  async function request(path,method='GET',body) {
    return fetch(endpoint+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
  }
  return {
    async create(collection,id,data) {
      const result=await request(`/${collection}?documentId=${encodeURIComponent(id)}`,'POST',{fields:fields(data)});
      if(result.status===409)return false;
      if(!result.ok)throw Error('Cannot create website record.');
      return true;
    },
    async get(collection,id) {
      const result=await request(`/${collection}/${encodeURIComponent(id)}`);
      if(result.status===404)return null;
      if(!result.ok)throw Error('Cannot read website record.');
      return decode(await result.json());
    },
    async list(collection) {
      const all=[];
      let page='';
      do {
        const result=await request(`/${collection}?pageSize=300${page?'&pageToken='+encodeURIComponent(page):''}`);
        if(!result.ok)throw Error('Cannot list website records.');
        const data=await result.json();
        all.push(...(data.documents||[]).map(decode));page=data.nextPageToken;
      }while(page);
      return all;
    },
    async updateLead(id,changes,actor) {
      const name=`projects/${project}/databases/(default)/documents`;
      const auditId=crypto.randomUUID();
      const result=await request(':commit','POST',{writes:[
        {update:{name:`${name}/leads/${id}`,fields:fields(changes)},updateMask:{fieldPaths:Object.keys(changes)},currentDocument:{exists:true}},
        {update:{name:`${name}/audit/${auditId}`,fields:fields({actor,action:'lead.update',target:id,result:'succeeded',createdAt:new Date().toISOString()})},currentDocument:{exists:false}},
      ]});
      if(!result.ok)throw Error('Cannot update lead.');
    },
    async patch(collection,id,changes,updateTime) {
      const name=`projects/${project}/databases/(default)/documents/${collection}/${id}`;
      const result=await request(':commit','POST',{writes:[{update:{name,fields:fields(changes)},updateMask:{fieldPaths:Object.keys(changes)},currentDocument:updateTime?{updateTime}:{exists:true}}]});
      // Firestore reports a changed record as HTTP 400 FAILED_PRECONDITION.
      if(!result.ok&&['FAILED_PRECONDITION','ABORTED'].includes((await result.clone().json().catch(()=>({}))).error?.status))return false;
      if(!result.ok)throw Error('Cannot update website record.');
      return true;
    },
  };
}

export async function changeAdminPin(env,current,pin) {
  if(!validPin(current)||!validPin(pin))return false;
  const login=await adminAuth(env,'signInWithPassword',{email:env.ADMIN_EMAIL,password:current,returnSecureToken:true});
  if(!login||!await verifyAdmin(env,login.idToken))return false;
  const result=await adminAuth(env,'update',{idToken:login.idToken,password:pin,returnSecureToken:true});
  return !!result;
}

// New customers receive a new owner membership and business in the ERP. An
// operation-specific UID plus create-only writes allows safe retries.
export async function provisionCustomer(env,operation) {
  websiteProject(env);
  const project=env.ERP_FIREBASE_PROJECT_ID;
  const authEmulator=loopback(env.ERP_AUTH_EMULATOR);
  const dbEmulator=loopback(env.ERP_FIRESTORE_EMULATOR);
  if((authEmulator||dbEmulator)&&(!authEmulator||!dbEmulator||!project.startsWith('demo-')))throw Error('Both ERP emulators are required for demo provisioning.');
  const token=authEmulator?'owner':await serviceToken(env.ERP_FIREBASE_SERVICE_ACCOUNT,project);
  const authRoot=`${authEmulator?authEmulator+'/identitytoolkit.googleapis.com/v1':identity}/projects/${project}`;
  const root=`${dbEmulator||'https://firestore.googleapis.com'}/v1/projects/${project}/databases/(default)/documents`;
  const authKey=env.ERP_FIREBASE_API_KEY||'demo-key';
  const headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
  const send=(url,data)=>fetch(url,{method:'POST',headers,body:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
  const get=async path=>{
    const response=await fetch(`${root}/${path}`,{headers,signal:AbortSignal.timeout(8000)});
    if(response.status===404)return null;
    if(!response.ok)throw Error('ERP document lookup failed.');
    return decode(await response.json());
  };
  const uid='ordo_'+operation.id.replaceAll('-','');
  const bid=operation.businessId;
  const business=await get(`businesses/${bid}`);
  const member=business?await get(`businesses/${bid}/members/${uid}`):null;
  if(business&&(!member||member.role!=='owner'||member.email!==operation.email))throw Error('Business ID already exists.');
  const lookup=async()=>{
    const response=await send(`${authRoot}/accounts:lookup?key=${encodeURIComponent(authKey)}`,{email:[operation.email]});
    if(!response.ok)throw Error('ERP account lookup failed.');
    return (await response.json()).users?.[0];
  };
  let account=await lookup();
  if(account&&account.localId!==uid)throw Error('Email already belongs to an ERP account.');
  if(!account){
    const result=await send(`${authRoot}/accounts?key=${encodeURIComponent(authKey)}`,{localId:uid,email:operation.email,password:crypto.randomUUID()+crypto.randomUUID(),displayName:operation.name,emailVerified:false});
    if(!result.ok){account=await lookup();if(account?.localId!==uid)throw Error('ERP account could not be created.');}
    else if((await result.json()).localId!==uid)throw Error('Unexpected ERP account ID.');
  }
  if(!business){
    const name=`projects/${project}/databases/(default)/documents/businesses/${bid}`;
    const result=await send(`${root}:commit`,{writes:[
      {update:{name,fields:fields({name:operation.business,storeName:operation.storeName,currency:'TND',exponent:3,timezone:'Africa/Tunis',advanced:operation.mode==='advanced'})},currentDocument:{exists:false}},
      {update:{name:`${name}/members/${uid}`,fields:fields({name:operation.name,email:operation.email,role:'owner',active:true,register:'01',store:'main'})},currentDocument:{exists:false}},
    ]});
    if(!result.ok){const retry=await get(`businesses/${bid}/members/${uid}`);if(!retry||retry.email!==operation.email||retry.role!=='owner')throw Error('ERP business creation failed; retry this operation.');}
  }
  return {uid,businessId:bid};
}
