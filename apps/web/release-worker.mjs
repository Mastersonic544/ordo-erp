import { checkoutRequest, verifyUser } from './checkout-worker.mjs';

const projectId = env => env.FIREBASE_PROJECT_ID || 'ordo-workspace-demo';
async function cloudinarySignature(params, secret) {
  const unsigned = Object.keys(params).sort().map(key => key + '=' + params[key]).join('&');
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(unsigned + secret));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function uploadImage(request, env) {
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  const origin = request.headers.get('Origin');
  const url = new URL(request.url);
  if (origin && origin !== url.origin && origin !== 'http://tauri.localhost' && origin !== 'https://tauri.localhost') {
    return Response.json({ error: 'Access denied.' }, { status: 403 });
  }
  try {
    const uid = await verifyUser(env, request);
    const form = await request.formData();
    const file = form.get('file');
    const bid = String(form.get('bid') ?? '');
    if (!(file instanceof Blob)) return Response.json({ error: 'Choose an image to upload.' }, { status: 400 });
    if (file.size > 10_000_000) return Response.json({ error: 'Choose an image under 10 MB.' }, { status: 413 });
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(bid)) return Response.json({ error: 'Invalid workspace.' }, { status: 400 });
    const memberReply = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId(env)}/databases/(default)/documents/businesses/${encodeURIComponent(bid)}/members/${encodeURIComponent(uid)}`, {
      headers: { Authorization: request.headers.get('Authorization') ?? '' },
    });
    if (!memberReply.ok) return Response.json({ error: 'Access denied.' }, { status: 403 });
    const member = (await memberReply.json()).fields ?? {};
    if (member.active?.booleanValue !== true || !(member.role?.stringValue === 'owner' || member.job?.stringValue === 'manager')) {
      return Response.json({ error: 'Only owners and managers can upload item images.' }, { status: 403 });
    }
    const cloud = env.CLOUDINARY_CLOUD_NAME || 'dijh95szd';
    const preset = env.CLOUDINARY_UPLOAD_PRESET || 'aklh3rbr';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const params = { folder: 'ordo', timestamp, upload_preset: preset, format: 'webp' };
    const cloudForm = new FormData();
    cloudForm.append('file', file, file.name || 'item.webp');
    for (const [key, value] of Object.entries(params)) cloudForm.append(key, value);
    if (env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
      try {
        cloudForm.append('api_key', env.CLOUDINARY_API_KEY);
        cloudForm.append('signature', await cloudinarySignature(params, env.CLOUDINARY_API_SECRET));
      } catch {
        cloudForm.delete('api_key');
        cloudForm.delete('signature');
      }
    }
    let cloudReply = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, { method: 'POST', body: cloudForm });
    let result = await cloudReply.json().catch(() => ({}));
    if ((!cloudReply.ok || !result.secure_url) && (env.CLOUDINARY_API_KEY || env.CLOUDINARY_API_SECRET)) {
      const fallback = new FormData();
      fallback.append('file', file, file.name || 'item.webp');
      fallback.append('upload_preset', preset);
      fallback.append('folder', 'ordo');
      cloudReply = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, { method: 'POST', body: fallback });
      result = await cloudReply.json().catch(() => ({}));
    }
    if (!cloudReply.ok || !result.secure_url) return Response.json({ error: result.error?.message ?? 'The image upload failed.' }, { status: 502 });
    return Response.json({ url: result.secure_url });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'The image upload failed.' }, { status: error?.status && Number.isInteger(error.status) ? error.status : 400 });
  }
}

const accountServices = 'https://ordo.ordo-workspace-demo.workers.dev';
const routes = new Map([
  ['/api/cashier-login', ['POST']],
  ['/api/push-key', ['GET']],
  ['/api/push-subscription', ['POST','DELETE']],
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/upload-image') {
      const origin = request.headers.get('Origin');
      const desktop = origin === 'http://tauri.localhost' || origin === 'https://tauri.localhost';
      const cors = desktop ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' } : {};
      if (desktop && request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      const response = await uploadImage(request, env);
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(cors)) headers.set(name, value);
      headers.set('Cache-Control', 'no-store');
      return new Response(response.body, { status: response.status, headers });
    }
    if (url.pathname === '/api/checkout') {
      const origin = request.headers.get('Origin');
      const desktop = origin === 'http://tauri.localhost' || origin === 'https://tauri.localhost';
      const cors = desktop ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' } : {};
      if (desktop && request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      const response = await checkoutRequest(request, env);
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(cors)) headers.set(name, value);
      headers.set('Cache-Control', 'no-store');
      return new Response(response.body, { status: response.status, headers });
    }
    const allowed = routes.get(url.pathname);
    if (!allowed) return env.ASSETS.fetch(request);
    if (!allowed.includes(request.method)) return new Response(null,{status:405,headers:{Allow:allowed.join(', ')}});
    if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) return new Response(null,{status:403});
    const headers = new Headers({Origin:accountServices});
    for (const name of ['Authorization','Content-Type']) {
      const value=request.headers.get(name);
      if(value)headers.set(name,value);
    }
    let response;
    try {
      response=await fetch(accountServices+url.pathname,{
        method:request.method,headers,body:request.body,redirect:'manual',
      });
    } catch {
      return Response.json({error:'ORDO account services are temporarily unavailable.'},{status:502});
    }
    if(response.status>=300&&response.status<400)
      return Response.json({error:'ORDO account services returned an unexpected redirect.'},{status:502});
    return new Response(response.body,{status:response.status,headers:{
      'Content-Type':response.headers.get('Content-Type')??'application/json',
      'Cache-Control':'no-store',
    }});
  },
};
