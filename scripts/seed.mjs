import { readFile } from 'node:fs/promises';
const fixtures = JSON.parse(await readFile(new URL('../packages/contracts/fixtures.json', import.meta.url), 'utf8'));
const auth = 'http://127.0.0.1:9099';
const db = 'http://127.0.0.1:18080';
const project = 'demo-ordo';
const documents = db + '/v1/projects/' + project + '/databases/(default)/documents';
const accounts = { owner: 'owner', cashier: 'cashier', cashier2: 'cashier', other: 'owner' };

async function send(url, method, body, headers = {}) {
  const result = await fetch(url, { method, headers: {'Content-Type': 'application/json', ...headers}, body: body ? JSON.stringify(body) : undefined });
  if (!result.ok) throw new Error(method + ' ' + new URL(url).pathname + ' returned ' + result.status);
  return result.json();
}

function value(input) {
  if (typeof input === 'string') return {stringValue: input};
  if (typeof input === 'number') return {integerValue: String(input)};
  return {booleanValue: input};
}
async function put(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([key, item]) => [key, value(item)]));
  await send(documents + '/' + path, 'PATCH', {fields}, {Authorization: 'Bearer owner'});
}

if (process.argv.includes('--reset')) {
  await send(db + '/emulator/v1/projects/' + project + '/databases/(default)/documents', 'DELETE');
  await send(auth + '/emulator/v1/projects/' + project + '/accounts', 'DELETE');
}
for (const [uid, role] of Object.entries(accounts)) {
  await send(auth + '/identitytoolkit.googleapis.com/v1/projects/' + project + '/accounts','POST', {
    localId: uid, email: uid + '@ordo.test', password: 'Ordo-demo-2026', emailVerified: true
  }, {Authorization: 'Bearer owner'});
  const tenant = uid === 'other' ? 'other' : 'atlas';
  await put('businesses/' + tenant + '/members/' + uid, {active: true, role, register: uid === 'cashier2' ? '02' : '01'});
}
for (const tenant of ['atlas', 'other']) {
  const base = 'businesses/' + tenant;
  await put(base, {...fixtures.business, ...(tenant === 'other' ? {name: 'Other Store'} : {})});
  for (const [pid, {quantity, threshold, ...product}] of Object.entries(fixtures.products)) {
    await put(base + '/products/' + pid, product);
    await put(base + '/stocks/' + pid, {quantity, threshold, version: 1});
  }
}
console.log('Seeded two emulator businesses and four development accounts.');
