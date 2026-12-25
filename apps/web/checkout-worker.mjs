const PROJECT = env => env.FIREBASE_PROJECT_ID || 'ordo-workspace-demo';
const WEB_KEY = env => env.FIREBASE_WEB_API_KEY || 'AIzaSyB7o4QMFhts-VfVLOqTrjPJEAIk1I6aLTc';
const API = 'https://firestore.googleapis.com/v1';
const IDENTITY = 'https://identitytoolkit.googleapis.com/v1';
const CLIENT_ID = '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com';
const CLIENT_SECRET = 'j9iVZfS8kkCEFUPaAeJV0sAi';
export const SERVER_MAX_BASKET_LINES = 500;
let cachedToken;

function fail(message, status = 400) { return Object.assign(new Error(message), { status }); }
function field(value) { return value === undefined ? undefined : encodeValue(value); }
function encodeFields(data) {
  const fields = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (['createdAt','updatedAt','expiresAt','syncedAt'].includes(key) && typeof value === 'string') fields[key] = { timestampValue: value };
    else fields[key] = encodeValue(value);
  }
  return fields;
}
function encodeValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') return { mapValue: { fields: encodeFields(value) } };
  throw fail('Invalid value in checkout.');
}
function decodeValue(value) {
  if (!value) return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue.fields ?? {});
  return undefined;
}
function decodeFields(fields) { return Object.fromEntries(Object.entries(fields ?? {}).map(([k, v]) => [k, decodeValue(v)])); }

async function adminToken(env) {
  const now = Date.now();
  if (cachedToken?.expires > now + 60_000) return cachedToken.value;
  const secret = env.ORDO_REFRESH_TOKEN;
  if (!secret) throw fail('Checkout service is not configured.', 503);
  const reply = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: secret,
    }),
  });
  if (!reply.ok) throw fail('Checkout service authentication failed.', 502);
  const token = await reply.json();
  cachedToken = { value: token.access_token, expires: now + Number(token.expires_in || 3600) * 1000 };
  return cachedToken.value;
}
const docName = (env, ...segments) => `projects/${PROJECT(env)}/databases/(default)/documents/${segments.map(encodeURIComponent).join('/')}`;
async function fsBatchGet(env, paths) {
  if (env.store) return env.store.batchGet(paths);
  if (!paths.length) return new Map();
  const token = await adminToken(env);
  const reply = await fetch(`${API}/projects/${PROJECT(env)}/databases/(default)/documents:batchGet`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: paths }),
  });
  if (reply.status === 429) throw fail('Quota exceeded.', 429);
  if (!reply.ok) throw fail('Checkout data could not be loaded.', 502);
  const rows = await reply.json();
  const map = new Map();
  for (const row of rows) {
    if (row.found) map.set(row.found.name, { exists: true, data: decodeFields(row.found.fields ?? {}), updateTime: row.found.updateTime });
    else if (row.missing) map.set(row.missing, { exists: false });
  }
  return map;
}
async function fsCommit(env, writes) {
  if (env.store) return env.store.commit(writes);
  const token = await adminToken(env);
  const reply = await fetch(`${API}/projects/${PROJECT(env)}/databases/(default)/documents:commit`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
  if (reply.status === 429) throw fail('Quota exceeded.', 429);
  if (!reply.ok) {
    const text = await reply.text();
    let status = reply.status;
    if (reply.status === 400 && /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED/.test(text)) status = 409;
    throw fail(status === 409 ? 'Stock or checkout changed. Retry the sale.' : 'Checkout could not be committed.', status === 409 ? 409 : 502);
  }
  return reply.json();
}
export async function verifyUser(env, request) {
  // The shop's own server brings its own accounts and database.
  if (env.store) return env.store.verifyUser(request);
  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) throw fail('Sign in to continue.', 401);
  const reply = await fetch(`${IDENTITY}/accounts:lookup?key=${encodeURIComponent(WEB_KEY(env))}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: authorization.slice(7) }),
  });
  if (!reply.ok) throw fail('Sign in to continue.', 401);
  const uid = (await reply.json()).users?.[0]?.localId;
  if (!uid) throw fail('Sign in to continue.', 401);
  return uid;
}
function percentDiscount(amount, rate) {
  if (!Number.isInteger(rate) || rate < 0 || rate > 10_000) throw fail('Enter a discount between 0% and 100%.');
  return Number((BigInt(amount) * BigInt(rate) + 5000n) / 10000n);
}
function priceBasket(lines, basketDiscount = 0, basketDiscountBps) {
  const gross = lines.map(line => line.price * line.quantity);
  const itemDiscounts = lines.map((line, index) => line.itemDiscountBps == null
    ? line.itemDiscount ?? 0 : percentDiscount(gross[index], line.itemDiscountBps));
  const amounts = gross.map((amount, index) => {
    const discount = itemDiscounts[index];
    if (!Number.isSafeInteger(discount) || discount < 0 || discount > amount) throw fail('Item discount exceeds the line amount.');
    return amount - discount;
  });
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0);
  if (basketDiscountBps != null) basketDiscount = percentDiscount(subtotal, basketDiscountBps);
  if (!Number.isSafeInteger(basketDiscount) || basketDiscount < 0 || basketDiscount > subtotal) throw fail('Basket discount exceeds the subtotal.');
  let cumulative = 0n, allocated = 0;
  const shares = amounts.map(amount => {
    cumulative += BigInt(amount);
    const through = subtotal === 0 ? 0 : Number(cumulative * BigInt(basketDiscount) / BigInt(subtotal));
    const share = through - allocated; allocated = through; return share;
  });
  return { subtotal, total: subtotal - basketDiscount, discounts: shares.map((share, index) => share + itemDiscounts[index]) };
}
function splitVat(amount, rate) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isInteger(rate) || rate < 0 || rate > 10_000) throw fail('Invalid TVA calculation.');
  const divisor = BigInt(10_000 + rate);
  const vat = Number((BigInt(amount) * BigInt(rate) + divisor / 2n) / divisor);
  return { net: amount - vat, vat, gross: amount };
}
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

export async function checkoutRequest(request, env) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin && origin !== 'http://tauri.localhost' && origin !== 'https://tauri.localhost') {
    return Response.json({ error: 'Access denied.' }, { status: 403 });
  }
  try {
    const text = await request.text();
    if (text.length > 500_000) throw fail('Basket is too large.', 413);
    let body;
    try { body = JSON.parse(text); } catch { throw fail('Invalid checkout request.'); }
    const { bid, basket, method, received, store, soldAt } = body ?? {};
    // A sale made offline keeps its time and price, and may take stock below zero.
    const late = soldAt !== undefined;
    const made = Date.parse(soldAt);
    if (late && !(made < Date.now() + 86_400_000 && made > Date.now() - 60 * 86_400_000)) throw fail('Check the time of this offline sale.');
    if (!validId(bid) || !basket || !validId(basket.id)) throw fail('Invalid checkout request.');
    const lines = basket?.lines;
    if (!Array.isArray(lines) || !lines.length || lines.length > SERVER_MAX_BASKET_LINES) throw fail('Check the items in this basket.');
    if (new Set(lines.map(line => line?.product)).size !== lines.length) throw fail('Check the items in this basket.');
    for (const line of lines) {
      if (!line || !validId(line.product) || !isInt(line.quantity, 1, 999) || !isInt(line.price, 1, 100_000_000) || !isInt(line.version, 1, 1_000_000_000)) throw fail('Check the items in this basket.');
      if (line.itemDiscount != null && !isInt(line.itemDiscount, 0, 100_000_000_000)) throw fail('Check the item discount.');
      if (line.itemDiscountBps != null && !isInt(line.itemDiscountBps, 0, 10_000)) throw fail('Check the item discount.');
    }
    const saleStore = typeof store === 'string' && validId(store) ? store : 'main';
    if (!['cash', 'unpaid', 'deposit'].includes(method)) throw fail('Check the payment method.');
    if (!Number.isSafeInteger(received) || received < 0 || received > 100_000_000_000) throw fail('Check cash received.');
    const uid = await verifyUser(env, request);
    const paths = [
      docName(env, 'businesses', bid),
      docName(env, 'businesses', bid, 'members', uid),
      docName(env, 'businesses', bid, 'sales', basket.id),
      ...(saleStore !== 'main' ? [docName(env, 'businesses', bid, 'stores', saleStore)] : []),
      ...(basket.customerId ? [docName(env, 'businesses', bid, 'customers', String(basket.customerId))] : []),
      ...(basket.quoteId ? [docName(env, 'businesses', bid, 'quotes', String(basket.quoteId))] : []),
      ...lines.flatMap(line => [
        docName(env, 'businesses', bid, 'products', line.product),
        saleStore === 'main'
          ? docName(env, 'businesses', bid, 'stocks', line.product)
          : docName(env, 'businesses', bid, 'stores', saleStore, 'stocks', line.product),
      ]),
    ];
    const docs = await fsBatchGet(env, paths);
    const get = path => docs.get(path) ?? { exists: false };
    const business = get(paths[0]).data;
    const member = get(paths[1]).data;
    if (!business || !member || member.active !== true) throw fail('This account does not have access to this workspace.', 403);
    const tasks = member.tasks ?? ['sales', 'customers', 'quotes'];
    const isOwner = member.role === 'owner';
    const canSell = isOwner || (member.role === 'cashier' && tasks.includes('sales') && saleStore === (member.store ?? 'main'));
    if (!canSell) throw fail('This account cannot complete this sale.', 403);
    if (saleStore !== 'main' && !get(docName(env, 'businesses', bid, 'stores', saleStore)).exists) throw fail('The selected store is unavailable.');
    const advanced = business.advanced === true;
    const customerId = String(basket.customerId ?? ''), customer = String(basket.customer ?? ''), customerPhone = String(basket.customerPhone ?? '');
    const channel = basket.channel;
    if (customer.length > 120 || customerPhone.length > 40) throw fail('Check the customer details.');
    if (!advanced) {
      if (customerId || domainPhonePresent(basket) || (channel && channel !== 'card')) throw fail('Advanced customer details are not enabled.');
    } else if (customer || customerId) {
      if (!validId(customerId)) throw fail('Select or create a customer for this sale.');
      if (!customer) throw fail('Enter the customer name.');
    }
    if (channel !== undefined && (!(channel === 'card' || (advanced && ['cheque', 'draft', 'transfer'].includes(channel))) || received <= 0)) throw fail('Check the payment channel.');
    const quoteId = basket.quoteId;
    if (quoteId !== undefined && (typeof quoteId !== 'string' || quoteId !== basket.id)) throw fail('Check the quote reference.');
    const { discounts, total } = priceBasket(lines, basket.basketDiscount, basket.basketDiscountBps);
    if (advanced && customerId) {
      const customerDoc = get(docName(env, 'businesses', bid, 'customers', customerId));
      if (!customerDoc.exists || customerDoc.data.name !== customer || !(customerDoc.data.store === saleStore || isOwner)) throw fail('Select a valid customer for this sale.');
    }
    const cash = basket.cash ?? undefined;
    if (cash !== undefined && (channel !== 'card' || method !== 'cash' || !isInt(cash, 1, total - 1))) throw fail('Check cash received.');
    if (channel && received > total) throw fail('The payment exceeds the current balance.');
    if (method === 'unpaid' && (!customer || total <= 0 || received !== 0)) throw fail('Enter the customer name for an unpaid sale.');
    if (method === 'cash' && (!Number.isSafeInteger(received) || received < total || received > 100_000_000_000)) throw fail('Check cash received.');
    if (method === 'deposit' && (!advanced || !customerId || !Number.isSafeInteger(received) || received < 0 || received >= total)) throw fail('Check cash received.');
    const snapshots = [];
    let saleLow = false;
    const stockUpdates = [];
    const now = new Date().toISOString();
    const createdAt = late ? new Date(made).toISOString() : now;
    for (const [index, line] of lines.entries()) {
      const product = get(docName(env, 'businesses', bid, 'products', line.product)).data;
      const stockPath = saleStore === 'main'
        ? docName(env, 'businesses', bid, 'stocks', line.product)
        : docName(env, 'businesses', bid, 'stores', saleStore, 'stocks', line.product);
      const stockDoc = get(stockPath);
      const stock = stockDoc.data;
      if (!product || line.version > product.version || (!late && (product.active !== true || product.price !== line.price || product.version !== line.version))) throw fail('Price or product changed. Re-add the item.');
      if (!stock || !Number.isInteger(line.quantity) || (!late && stock.quantity < line.quantity)) throw fail('Insufficient current stock.');
      const left = stock.quantity - line.quantity;
      const discount = discounts[index];
      const rate = product.vatRateBps;
      const vat = rate === undefined ? {} : { vatRateBps: rate, vatAmount: splitVat(line.price * line.quantity - discount, rate).vat };
      const lineLow = stock.quantity > stock.threshold && left <= stock.threshold;
      saleLow = saleLow || lineLow;
      snapshots.push({
        product: line.product, name: product.name, quantity: line.quantity, price: line.price,
        productVersion: line.version, ...(stock.costRef ? { costRef: stock.costRef } : {}),
        ...(discount ? { discount } : {}), ...vat, low: lineLow,
      });
      stockUpdates.push({
        update: { name: stockPath, fields: encodeFields({ quantity: left, version: stock.version + 1, kind: 'basket', ref: basket.id, line: index, updatedAt: now }) },
        updateMask: { fieldPaths: ['quantity', 'version', 'kind', 'ref', 'line', 'updatedAt'] },
        currentDocument: { updateTime: stockDoc.updateTime },
      });
    }
    if (quoteId) {
      const quoteDoc = get(docName(env, 'businesses', bid, 'quotes', quoteId));
      const quote = quoteDoc.data;
      if (!quoteDoc.exists || !Array.isArray(quote.lines) || quote.lines.length !== snapshots.length) throw fail('Check the quote items.');
      if (!advanced || !(isOwner || (quote.actor === uid && tasks.includes('quotes'))) || quote.store !== saleStore || quote.customerId !== customerId || quote.total !== total) throw fail('Check the quote items.');
      for (const [index, line] of snapshots.entries()) {
        const quoted = quote.lines[index];
        if (!quoted || quoted.product !== line.product || quoted.quantity !== line.quantity || quoted.price !== line.price
          || quoted.productVersion !== line.productVersion || (quoted.discount ?? 0) !== (line.discount ?? 0)) throw fail('Check the quote items.');
      }
    }
    const existingSale = get(docName(env, 'businesses', bid, 'sales', basket.id));
    if (existingSale.exists) {
      const sale = existingSale.data;
      const same = sale.actor === uid && sale.register === member.register && (sale.store ?? 'main') === saleStore && sale.method === method
        && sale.received === received && (sale.customer ?? '') === customer && (sale.customerId ?? '') === customerId
        && (sale.customerPhone ?? '') === customerPhone && (sale.channel ?? 'cash') === (channel ?? 'cash') && (sale.cash ?? 0) === (cash ?? 0)
        && (sale.quoteId ?? '') === (quoteId ?? '') && Array.isArray(sale.lines) && sale.lines.length === snapshots.length
        && sale.lines.every((line, index) => line.product === snapshots[index].product && line.quantity === snapshots[index].quantity
          && line.price === snapshots[index].price && line.productVersion === snapshots[index].productVersion && (line.discount ?? 0) === (snapshots[index].discount ?? 0));
      if (!same) throw fail('This reference already belongs to a different checkout.', 409);
      return Response.json({ sale: { ...sale, id: basket.id } });
    }
    const { costRef: unusedCost, vatRateBps: unusedRate, vatAmount: unusedVat, discount: unusedDiscount, ...firstLine } = snapshots[0];
    const saleData = {
      ...firstLine, low: saleLow, lines: snapshots, total, actor: uid, register: member.register, store: saleStore,
      currency: business.currency, method, received, customer, createdAt, ...(late ? { syncedAt: now } : {}),
      ...(quoteId ? { quoteId } : {}),
      ...(customerId ? { customerId, customerPhone } : {}),
      ...(channel ? { channel } : {}), ...(cash ? { cash } : {}),
    };
    const writes = [{
      update: { name: docName(env, 'businesses', bid, 'sales', basket.id), fields: encodeFields(saleData) },
      currentDocument: { exists: false },
    }, ...stockUpdates];
    if (method === 'deposit') writes.push({
      update: { name: docName(env, 'businesses', bid, 'receivableAlerts', basket.id), fields: encodeFields({ actor: uid, createdAt, open: true }) },
      currentDocument: { exists: false },
    });
    if (saleLow) writes.push({
      update: { name: docName(env, 'businesses', bid, 'notifyEvents', 'sale_' + basket.id), fields: encodeFields({ actor: uid, kind: 'sale', source: basket.id, createdAt: now }) },
      currentDocument: { exists: false },
    });
    if ((method === 'cash' && total > 0) || (method === 'deposit' && received > 0)) writes.push({
      update: { name: docName(env, 'businesses', bid, 'payments', basket.id), fields: encodeFields({ actor: uid, amount: method === 'cash' ? total : received, method: channel ?? 'cash', ...(cash ? { cash } : {}), approval: '', createdAt }) },
      currentDocument: { exists: false },
    });
    await fsCommit(env, writes);
    return Response.json({ sale: { ...saleData, id: basket.id } });
  } catch (error) {
    const status = error?.status && Number.isInteger(error.status) ? error.status : 400;
    return Response.json({ error: error instanceof Error ? error.message : 'Checkout could not be completed.' }, { status });
  }
}
function domainPhonePresent(basket) { return basket.customerPhone !== undefined && basket.customerPhone !== ''; }
