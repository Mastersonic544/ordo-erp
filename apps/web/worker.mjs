import {pushRequest,pushScheduled} from './push.mjs';

const identity = 'https://identitytoolkit.googleapis.com/v1';
const oauth = 'https://oauth2.googleapis.com/token';
const encoder = new TextEncoder();
const desktopOrigin = 'http://tauri.localhost';
const serviceTokens = new Map();

function response(status, data) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function jsonPart(value) {
  return base64url(encoder.encode(JSON.stringify(value)));
}

async function accountToken(secret) {
  const now = Math.floor(Date.now() / 1000);
  const credential = JSON.parse(secret);
  const cached=serviceTokens.get(credential.client_email);
  if (cached?.expires > now + 60) return cached.value;
  const pem = credential.private_key.replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), char => char.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const unsigned = jsonPart({ alg: 'RS256', typ: 'JWT' }) + '.' + jsonPart({
    iss: credential.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: oauth, iat: now, exp: now + 3600,
  });
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned));
  const reply = await fetch(oauth, {
    method: 'POST',
    signal: AbortSignal.timeout(6000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: unsigned + '.' + base64url(new Uint8Array(signature)),
    }),
  });
  if (!reply.ok) throw Error('Account service authentication failed.');
  const token = await reply.json();
  serviceTokens.set(credential.client_email,{value:token.access_token,expires:now+Number(token.expires_in)});
  return token.access_token;
}

async function androidNotification(env,registration,validateOnly=false){
  const token=await accountToken(env.PUSH_FCM_CREDENTIAL);
  return send('https://fcm.googleapis.com/v1/projects/'+env.FIREBASE_PROJECT_ID+'/messages:send',{
    validate_only:validateOnly,
    message:{token:registration,data:{destination:'history'},android:{priority:'high',ttl:'300s',collapse_key:'ordo-activity'}},
  },token);
}

function send(url, data, token, method = 'POST') {
  return fetch(url, {
    method,
    signal: AbortSignal.timeout(6000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(data),
  });
}

async function changeCashierLogin(request, env) {
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) return response(401, { error: 'Sign in to continue.' });
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin && origin !== desktopOrigin) return response(403, { error: 'Access denied.' });
  const body = await request.text();
  let change;
  try { change = body.length <= 2048 ? JSON.parse(body) : null; }
  catch { return response(400, { error: 'Invalid cashier details.' }); }
  if (!change || typeof change.uid !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(change.uid) ||
      change.business !== env.MANAGED_BUSINESS || (!change.email && !change.password)) {
    return response(400, { error: 'Invalid cashier details.' });
  }
  const { uid, email, password } = change;
  if (email !== undefined && (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return response(400, { error: 'Enter a valid email.' });
  }
  if (password !== undefined && (typeof password !== 'string' || password.length < 8 || password.length > 128)) {
    return response(400, { error: 'Use a password of 8 to 128 characters.' });
  }

  const current = await send(identity + '/accounts:lookup?key=' + env.FIREBASE_WEB_API_KEY, { idToken: authorization.slice(7) });
  if (!current.ok) return response(401, { error: 'Sign in to continue.' });
  const actor = (await current.json()).users?.[0]?.localId;
  if (!actor || actor === uid) return response(403, { error: 'Access denied.' });
  const business = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID +
    '/databases/(default)/documents/businesses/' + env.MANAGED_BUSINESS;
  const members = business + '/members/';
  const headers = { Authorization: authorization };
  const [requester, target] = await Promise.all([
    fetch(members + encodeURIComponent(actor), { headers }),
    fetch(members + encodeURIComponent(uid), { headers }),
  ]);
  if (!requester.ok || !target.ok) return response(403, { error: 'Access denied.' });
  const [owner, cashier] = await Promise.all([requester.json(), target.json()]);
  if (owner.fields?.role?.stringValue !== 'owner' || owner.fields?.active?.booleanValue !== true ||
      cashier.fields?.role?.stringValue !== 'cashier') return response(403, { error: 'Access denied.' });

  const lock = business + '/cashierLoginLocks/' + encodeURIComponent(uid);
  const prior = await fetch(lock, { headers, signal: AbortSignal.timeout(6000) });
  if (!prior.ok && prior.status !== 404) return response(502, { error: 'Cashier sign-in details could not be updated.' });
  const currentLock = prior.ok ? await prior.json() : null;
  if (Date.parse(currentLock?.fields?.expiresAt?.timestampValue) > Date.now()) {
    return response(409, { error: 'A sign-in change is in progress. Try again shortly.' });
  }
  const precondition = currentLock ? 'currentDocument.updateTime=' + encodeURIComponent(currentLock.updateTime) : 'currentDocument.exists=false';
  const acquired = await send(lock + '?' + precondition, {
    fields: { expiresAt: { timestampValue: new Date(Date.now() + 35_000).toISOString() } },
  }, authorization.slice(7), 'PATCH');
  if (!acquired.ok) return response(409, { error: 'A sign-in change is in progress. Try again shortly.' });
  const { updateTime } = await acquired.json();

  try {
    return await updateLogin(env, uid, email, password, members, authorization);
  } finally {
    // The precondition prevents a slow request from releasing a newer lease.
    await fetch(lock + '?currentDocument.updateTime=' + encodeURIComponent(updateTime),
      { method: 'DELETE', headers, signal: AbortSignal.timeout(6000) }).catch(() => {});
  }
}

async function updateLogin(env, uid, email, password, members, authorization) {
  const token = await accountToken(env.CASHIER_AUTH_CREDENTIAL);
  const project = identity + '/projects/' + env.FIREBASE_PROJECT_ID;
  const updated = await send(project + '/accounts:update', {
    localId: uid,
    ...(email ? { email: email.toLowerCase(), emailVerified: false } : {}),
    ...(password ? { password } : {}),
  }, token);
  if (!updated.ok) {
    const code = (await updated.json()).error?.message;
    if (code === 'EMAIL_EXISTS') return response(409, { error: 'An account already uses this email.' });
    return response(502, { error: 'Firebase could not update the cashier sign-in.' });
  }
  if (email) {
    const synced = await send(members + encodeURIComponent(uid) + '?updateMask.fieldPaths=email&currentDocument.exists=true',
      { fields: { email: { stringValue: email.toLowerCase() } } }, authorization.slice(7), 'PATCH');
    if (!synced.ok) return response(502, { error: 'Sign-in changed. Resubmit the email to sync the cashier profile.' });
  }
  return response(200, { updated: true });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/push-key' || pathname === '/api/push-subscription') {
      try { return await pushRequest(request,env,androidNotification); }
      catch { return response(502,{error:'Background alerts could not be updated.'}); }
    }
    if (pathname !== '/api/cashier-login') return env.ASSETS.fetch(request);
    const desktop=request.headers.get('Origin')===desktopOrigin;
    let result;
    if(desktop&&request.method==='OPTIONS')result=new Response(null,{status:204,headers:{
      'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Authorization,Content-Type',
    }});
    else try { result=await changeCashierLogin(request, env); }
    catch { result=response(502, { error: 'Cashier sign-in details could not be updated.' }); }
    if(desktop)result.headers.set('Access-Control-Allow-Origin',desktopOrigin);
    return result;
  },
  async scheduled(event,env){await pushScheduled(env,event.scheduledTime,androidNotification);},
};
