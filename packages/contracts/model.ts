import { language } from './language.ts';
import { splitVat } from './vat.ts';
import {activity,importantEvent} from './activity.ts';
import { initializeApp,type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  connectFirestoreEmulator, doc, getDocFromServer, getFirestore, runTransaction, serverTimestamp, collection,
  query, where, limit, orderBy, type Firestore, type Timestamp,
} from 'firebase/firestore';

export type Business = {name:string; storeName:string; currency:string; exponent:number; timezone:string; receiptLogo?:string; receiptWidth?:'a4'|'58'|'80'; advanced?:boolean; manufacturing?:boolean; alertStock?:boolean; alertActivity?:boolean; alertOverdue?:boolean; alertDigest?:boolean};
export const workerTasks=['sales','customers','quotes'] as const;
export type WorkerTask=(typeof workerTasks)[number];
export type Membership = {role:'owner'|'cashier'; active:boolean; register:string; store?:string; tasks?:WorkerTask[]};
export const canDo=(membership:Membership,task:WorkerTask)=>membership.role==='owner'||(membership.tasks??workerTasks).includes(task);
export type Product = {id:string; name:string; sku:string; barcode:string; category:string; unit:string; price:number; active:boolean; version:number; vatRateBps?:number};
export type Stock = {id:string; costRef?:string; quantity:number; threshold:number; version:number};
export type SaleLine = {product:string; costRef?:string; name:string; quantity:number; price:number; productVersion:number; low:boolean; vatRateBps?:number; vatAmount?:number};
export type SaleMethod = 'cash'|'unpaid'|'deposit';
export type Sale = {lines?:SaleLine[]; store?:string; customer?:string; customerId?:string; customerPhone?:string; channel?:PaymentChannel; id:string; actor:string; register:string; product:string; name:string; quantity:number; price:number; total:number; currency:string; productVersion:number; method:SaleMethod; received:number; low:boolean; createdAt:Timestamp};
export const paymentChannels = {cash:'Espèces',cheque:'Chèque',draft:'Traite',transfer:'Virement bancaire'} as const;
export type PaymentChannel = keyof typeof paymentChannels;
export type Payment = {id:string; saleId?:string; actor:string; amount:number; method:PaymentChannel; createdAt:Timestamp; approval:string; sequence?:number; cumulative?:number; tendered?:number};
export type Proposal = {id:string; actor:string; sale:string; register:string; amount:number; attempt:number; reason:string; operation:'recordCash'; expectedVersion:number; createdAt:Timestamp};
export type Decision = {id:string; actor:string; by:string; status:'approved'|'denied'|'cancelled'; createdAt:Timestamp};
export type Count = {store?:string; priorThreshold?:number; threshold?:number; id:string; actor:string; product:string; quantity:number; prior:number; version:number; reason:string; createdAt:Timestamp; low:boolean};
export type Cart = {id:string; product:string; quantity:number; price:number; version:number};
export const demoPassword = 'Ordo-demo-2026';
const settings=import.meta.env;
const cloudConfig={
  projectId:settings?.VITE_ORDO_FIREBASE_PROJECT_ID?.trim(),
  apiKey:settings?.VITE_ORDO_FIREBASE_API_KEY?.trim(),
  appId:settings?.VITE_ORDO_FIREBASE_APP_ID?.trim(),
  authDomain:settings?.VITE_ORDO_FIREBASE_AUTH_DOMAIN?.trim()
};
export const usingEmulators=!cloudConfig.projectId;
if(!usingEmulators&&(!cloudConfig.apiKey||!cloudConfig.appId||!cloudConfig.authDomain)) {
  throw Error('The hosted Firebase web app configuration is incomplete.');
}
export const tokens=usingEmulators?{projectId:'demo-ordo',apiKey:'demo-ordo',appId:'1:123:web:ordo'}:cloudConfig;

export function makeAuth(instance:FirebaseApp) {
  const auth=getAuth(instance);
  if(usingEmulators)connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  return auth;
}

export const app = () => {
  const instance=initializeApp(tokens);
  const auth=makeAuth(instance);
  const db=getFirestore(instance);
  if(usingEmulators)connectFirestoreEmulator(db,'127.0.0.1',18080);
  return {auth, db, ready:auth.authStateReady()};
};
export const storeDoc = (db:Firestore, bid:string, group:string, id:string) => doc(db, 'businesses', bid, group, id);
export const items = (db:Firestore, bid:string, group:string, actor?:string) => {
  const base = collection(db, 'businesses', bid, group);
  return group === 'products' || group === 'stocks' ? query(base, limit(1001)) :
    actor ? query(base, where('actor','==',actor), orderBy('createdAt','desc'),limit(100)) :
    query(base, orderBy('createdAt','desc'),limit(100));
};
export const money = (minor:number, b:Business) => new Intl.NumberFormat(language(), {
  style:'currency', currency:b.currency, minimumFractionDigits:b.exponent, maximumFractionDigits:b.exponent
}).format(minor / 10 ** b.exponent);
export function parseMoney(value:string, exponent:number) {
  const normalized=value.trim().replace(',','.');
  const [whole, fraction = ''] = normalized.split('.');
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized) || fraction.length > exponent) {
    throw Error('Enter a valid amount received.');
  }
  return Number(whole) * 10 ** exponent + Number(fraction.padEnd(exponent, '0'));
}
export function createCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => alphabet[byte & 31]).join('');
}
export const groupCode = (code:string) => code.match(/.{1,4}/g)?.join('-') ?? '';
export const requestStatus = (p:Proposal, d?:Decision, paid?:Payment) => {
  if (paid?.approval === p.id) return 'consumed';
  if (d && d.status !== 'approved') return d.status;
  if (Date.now() >= p.createdAt.toMillis()+900_000 || (d && Date.now()>=d.createdAt.toMillis()+300_000)) return 'expired';
  return d?.status ?? 'pending';
};

export async function checkout(db:Firestore, bid:string, actor:string, register:string, currency:string, cart:Cart, method:'cash'|'unpaid', received:number) {
  const saleRef = storeDoc(db,bid,'sales',cart.id);
  return runTransaction(db, async t => {
    const prior = await t.get(saleRef);
    if (prior.exists()) {
      const s = prior.data();
      if (s.actor !== actor || s.register !== register || s.product !== cart.product || s.quantity !== cart.quantity
        || s.productVersion !== cart.version || s.price !== cart.price || s.method !== method || s.received !== received) {
        throw Error('This draft reference already belongs to a different checkout. Check sales history.');
      }
      return;
    }
    const product = (await t.get(storeDoc(db,bid,'products',cart.product))).data() as Product | undefined;
    const stockRef = storeDoc(db,bid,'stocks',cart.product);
    const stock = (await t.get(stockRef)).data() as Stock | undefined;
    const total = cart.price * cart.quantity;
    if (!product?.active || product.price !== cart.price || product.version !== cart.version) throw Error('Price or product changed. Re-add the item.');
    if (!Number.isInteger(cart.quantity) || cart.quantity < 1 || cart.quantity > 999 || !stock || stock.quantity < cart.quantity) throw Error('Insufficient current stock.');
    if (method === 'cash' && (!Number.isSafeInteger(received) || received < total || received > 100_000_000_000)) throw Error('Check cash received.');
    const quantity = stock.quantity - cart.quantity;
    t.set(saleRef,{actor,register,product:cart.product,name:product.name,quantity:cart.quantity,price:cart.price,total,currency,
      productVersion:cart.version,method,received,low:stock.quantity>stock.threshold && quantity<=stock.threshold,createdAt:serverTimestamp()});
    t.update(stockRef,{quantity,version:stock.version+1,kind:'sale',ref:cart.id,updatedAt:serverTimestamp()});
    if (method === 'cash') t.set(storeDoc(db,bid,'payments',cart.id),{actor,amount:total,method,approval:'',createdAt:serverTimestamp()});
  });
}

export const maxBasketLines = 4;
export type BasketLine = Omit<Cart,'id'>;
export type Basket = {id:string; lines:BasketLine[]; customer?:string; customerId?:string; customerPhone?:string; channel?:PaymentChannel};
export const saleLines = (sale:Sale):SaleLine[] => sale.lines ?? [sale];
export function paidAmount(sale:Sale,payments:Payment[]){
  if(sale.method==='cash')return sale.total;
  const initial=sale.method==='deposit'?sale.received:0;
  const revision=latestPaymentRevision(sale,payments);
  return revision?.cumulative??(initial+payments.reduce((sum,row)=>sum+((sale.method==='deposit'?row.saleId===sale.id:row.id===sale.id)?row.amount:0),0));
}

export function paymentRevisions(sale:Sale,payments:Payment[]){
  return payments.filter(payment=>payment.saleId===sale.id&&payment.sequence!==undefined).sort((a,b)=>b.sequence!-a.sequence!);
}

export function latestPaymentRevision(sale:Sale,payments:Payment[]){
  return paymentRevisions(sale,payments)[0];
}

export async function addBalancePayment(db:Firestore,bid:string,sale:Sale,recordedBy:string,tendered:number,method:PaymentChannel,id:string){
  const entry=storeDoc(db,bid,'payments',id);
  const balance=storeDoc(db,bid,'saleBalances',sale.id);
  const legacy=storeDoc(db,bid,'payments',sale.method==='deposit'?sale.id+'_balance':sale.id);
  return runTransaction(db,async t=>{
    const saleAlert=storeDoc(db,bid,'receivableAlerts',sale.id);
    const [saved,state,closed,alert]=await Promise.all([t.get(entry),t.get(balance),t.get(legacy),t.get(saleAlert)]);
    if(saved.exists())return;
    const previous=state.data();
    const paid=previous?.paid??(sale.method==='deposit'?sale.received:0);
    const remaining=sale.total-paid;
    if(closed.exists()||sale.method==='cash'||remaining<=0)throw Error('This receipt is already settled.');
    if(!Number.isSafeInteger(tendered)||tendered<=0||tendered>100_000_000_000)throw Error('Enter a valid payment amount.');
    if(tendered>remaining&&method!=='cash')throw Error('The payment exceeds the current balance.');
    const amount=Math.min(remaining,tendered),cumulative=paid+amount,sequence=(previous?.sequence??0)+1;
    t.set(entry,{saleId:sale.id,actor:sale.actor,amount,method,approval:'',recordedBy,createdAt:serverTimestamp(),tendered,cumulative,sequence});
    t.set(balance,{actor:sale.actor,paid:cumulative,sequence,payment:id});
    if(cumulative===sale.total&&alert.exists())t.update(saleAlert,{open:false});
  });
}

export function receiptVat(sale:Sale) {
  const lines=saleLines(sale);
  if(lines.some(line=>line.vatAmount===undefined))return undefined;
  const vat=lines.reduce((sum,line)=>sum+(line.vatAmount??0),0);
  return {net:sale.total-vat,vat,gross:sale.total};
}

export function parseUnitCost(value:string, exponent:number) {
  if(!value.trim())return undefined;
  const amount=parseMoney(value,exponent);
  if(amount>100_000_000)throw Error('Enter a unit cost within range.');
  return amount;
}

export async function reportProfit(db:Firestore,bid:string,sales:Sale[]) {
  const costed=sales.map(saleLines).filter(lines=>lines.every(line=>line.costRef));
  const lines=costed.flat();
  const missingReceipts=sales.length-costed.length;
  if(missingReceipts>0&&!lines.length)return {amount:null,missingReceipts};
  const refs=[...new Set(lines.flatMap(line=>line.costRef?[line.costRef]:[]))];
  const costs=new Map(await Promise.all(refs.map(async id=>{
    const snapshot=await getDocFromServer(storeDoc(db,bid,'stockCosts',id));
    const unitCost=snapshot.data()?.unitCost;
    if(!Number.isSafeInteger(unitCost))throw Error('A recorded unit cost is unavailable.');
    return [id,unitCost as number] as const;
  })));
  const amount=lines.reduce((profit,line)=>profit+(line.price-costs.get(line.costRef!)!)*line.quantity-(line.vatAmount??0),0);
  return {amount,missingReceipts};
}
export const stockDoc = (db:Firestore,bid:string,store:string,product:string) =>
  store === 'main' ? storeDoc(db,bid,'stocks',product) : doc(db,'businesses',bid,'stores',store,'stocks',product);

export async function sellBasket(db:Firestore,bid:string,actor:string,register:string,store:string,currency:string,basket:Basket,method:SaleMethod,received:number) {
  const ref = storeDoc(db,bid,'sales',basket.id);
  return runTransaction(db,async t => {
    const prior = await t.get(ref);
    if (prior.exists()) {
      const sale = prior.data() as Sale;
      if (sale.actor!==actor || sale.register!==register || (sale.store??'main')!==store || sale.method!==method ||
          sale.received!==received || (sale.customer??'')!==(basket.customer??'') || (sale.customerId??'')!==(basket.customerId??'') ||
          (sale.customerPhone??'')!==(basket.customerPhone??'') || (sale.channel??'cash')!==(basket.channel??'cash') || saleLines(sale).length!==basket.lines.length ||
          !saleLines(sale).every((line,i)=>line.product===basket.lines[i].product && line.quantity===basket.lines[i].quantity &&
            line.price===basket.lines[i].price && line.productVersion===basket.lines[i].version))
        throw Error('This reference already belongs to a different checkout.');
      return {...sale,id:prior.id};
    }
    if (method==='unpaid' && !basket.customer) throw Error('Enter the customer name for an unpaid sale.');
    if (method==='deposit' && !basket.customerId) throw Error('Select or create a customer for this sale.');
    if (!basket.lines.length || basket.lines.length>maxBasketLines || new Set(basket.lines.map(l=>l.product)).size!==basket.lines.length)
      throw Error('Check the items in this basket.');
    const entries = await Promise.all(basket.lines.map(async line => {
      const stockRef = stockDoc(db,bid,store,line.product);
      const [p,s] = await Promise.all([t.get(storeDoc(db,bid,'products',line.product)),t.get(stockRef)]);
      const product = p.data() as Product | undefined, stock = s.data() as Stock | undefined;
      if (!product?.active || product.price!==line.price || product.version!==line.version) throw Error('Price or product changed. Re-add the item.');
      if (!stock || !Number.isInteger(line.quantity) || line.quantity<1 || line.quantity>999 || stock.quantity<line.quantity)
        throw Error('Insufficient current stock.');
      const left = stock.quantity-line.quantity;
      const rate = product.vatRateBps;
      const vat = rate===undefined ? {} : {vatRateBps:rate, vatAmount:splitVat(line.price*line.quantity,'taxIncluded',rate).vat};
      const snapshot:SaleLine = {product:line.product,name:product.name,quantity:line.quantity,price:line.price,
        productVersion:line.version,...(stock.costRef?{costRef:stock.costRef}:{}),...vat,low:stock.quantity>stock.threshold && left<=stock.threshold};
      return {stockRef,stock,left,snapshot};
    }));
    const lines = entries.map(e=>e.snapshot);
    const total = lines.reduce((sum,l)=>sum+l.price*l.quantity,0);
    if (method==='cash' && (!Number.isSafeInteger(received) || received<total || received>100_000_000_000)) throw Error('Check cash received.');
    if (method==='deposit' && (!Number.isSafeInteger(received) || received<0 || received>=total)) throw Error('Check cash received.');
    if (basket.channel&&basket.channel!=='cash'&&received>total)throw Error('The payment exceeds the current balance.');
    const {costRef: firstCost, vatRateBps: firstRate, vatAmount: firstVat, ...firstLine}=lines[0];
    const data = {...firstLine,low:lines.some(l=>l.low),lines,total,actor,register,store,currency,method,received,customer:basket.customer??'',
      ...(basket.customerId?{customerId:basket.customerId,customerPhone:basket.customerPhone??'',...(basket.channel?{channel:basket.channel}:{})}:{}),createdAt:serverTimestamp()};
    t.set(ref,data);
    if(method==='deposit')t.set(storeDoc(db,bid,'receivableAlerts',basket.id),{actor,createdAt:serverTimestamp(),open:true});
    if(data.low)t.set(...importantEvent(db,bid,actor,'sale',basket.id));
    entries.forEach(({stockRef,stock,left},index)=>t.update(stockRef,{quantity:left,version:stock.version+1,kind:'basket',ref:basket.id,line:index,updatedAt:serverTimestamp()}));
    if (method==='cash'||(method==='deposit'&&received>0)) t.set(storeDoc(db,bid,'payments',basket.id),
      {actor,amount:method==='cash'?total:received,method:basket.channel??'cash',approval:'',createdAt:serverTimestamp()});
    return undefined;
  }).then(async prior=>prior??({...(await getDocFromServer(ref)).data() as Sale,id:basket.id}));
}
export async function collectCash(db:Firestore,bid:string,sale:Sale,recordedBy:string) {
  const deposit=sale.method==='deposit';
  const ref = storeDoc(db,bid,'payments',deposit?sale.id+'_balance':sale.id);
  await runTransaction(db,async t=>{
    const alert=storeDoc(db,bid,'receivableAlerts',sale.id);
    const [existing,notice]=await Promise.all([t.get(ref),t.get(alert)]);
    if (existing.exists()) return;
    t.set(ref,{actor:sale.actor,amount:deposit?sale.total-sale.received:sale.total,
      ...(deposit?{saleId:sale.id}:{}),method:'cash',approval:'',recordedBy,createdAt:serverTimestamp()});
    if(notice.exists())t.update(alert,{open:false});
  });
}

export async function propose(db:Firestore, bid:string, sale:Sale, attempt:number, reason:string) {
  return runTransaction(db, async t => {
    const ref = storeDoc(db,bid,'approvalRequests',sale.id+'_'+attempt);
    const existing = await t.get(storeDoc(db,bid,'sales',sale.id));
    const payment = await t.get(storeDoc(db,bid,'payments',sale.id));
    if (!existing.exists() || payment.exists()) throw Error('The sale no longer has an outstanding balance.');
    t.set(ref,{actor:sale.actor,sale:sale.id,register:sale.register,amount:sale.total,attempt,reason:reason.trim(),operation:'recordCash',
      expectedVersion:1,createdAt:serverTimestamp()});
  });
}

export async function decide(db:Firestore,bid:string, by:string,p:Proposal,status:Decision['status']) {
  const code = status === 'approved' ? createCode() : '';
  await runTransaction(db, async t => {
    const request = await t.get(storeDoc(db,bid,'approvalRequests',p.id));
    if (!request.exists()) throw Error('Request no longer available.');
    t.set(storeDoc(db,bid,'approvalDecisions',p.id),{actor:p.actor,by,status,createdAt:serverTimestamp()});
    if (code) t.set(storeDoc(db,bid,'approvalGrants',p.id),{code});
  });
  return code;
}

export async function redeem(db:Firestore,bid:string,p:Proposal,input:string) {
  const code = input.toUpperCase().replace(/[\s-]/g,'');
  if (!/^[A-HJ-NP-Z2-9]{16}$/.test(code)) throw Error('Enter the 16-character approval code.');
  const payment = storeDoc(db,bid,'payments',p.sale);
  try {
    await runTransaction(db,async t => {
      const prior = await t.get(payment);
      if (prior.exists()) {
        if (prior.data().approval !== p.id) throw Error('This sale has already been paid.');
        return;
      }
      t.set(payment,{actor:p.actor,amount:p.amount,method:'cash',createdAt:serverTimestamp(),approval:p.id});
      t.set(storeDoc(db,bid,'redemptions',p.id),{sale:p.sale,code});
    });
  } catch (error) {
    // Rules may reject a concurrent duplicate before the SDK can retry its transaction.
    const authoritative = await getDocFromServer(payment).catch(()=>undefined);
    if (authoritative?.data()?.approval !== p.id) throw error;
  }
}

export async function countStock(db:Firestore,bid:string,actor:string,stock:Stock,quantity:number,reason:string,id:string,store='main',threshold=stock.threshold,unitCost?:number) {
  if (![quantity,threshold].every(value=>Number.isInteger(value)&&value>=0&&value<=1_000_000))
    throw Error('Enter a valid whole quantity and threshold.');
  if(unitCost!==undefined&&(!Number.isSafeInteger(unitCost)||unitCost<0||unitCost>100_000_000))throw Error('Enter a unit cost within range.');
  if (stock.version>0 && reason.trim().length<3) throw Error('Enter a reason for the adjustment.');
  const ref = stockDoc(db,bid,store,stock.id);
  const movement = storeDoc(db,bid,'stockCounts',id);
  return runTransaction(db,async t => {
    if ((await t.get(movement)).exists()) return;
    const before = (await t.get(ref)).data() as Stock|undefined;
    if ((before?.version??0)!==stock.version) throw Error('Stock changed. Reopen the item and try again.');
    const product=!before?(await t.get(storeDoc(db,bid,'products',stock.id))).data():undefined;
    const cost=unitCost===undefined?{}:{costRef:id};
    if(unitCost!==undefined)t.set(storeDoc(db,bid,'stockCosts',id),{product:stock.id,store,unitCost});
    if (!before) {
      t.set(ref,{quantity,threshold,version:1,...cost});
      t.set(...activity(db,bid,actor,'Opening stock',product?.name??stock.id,store,quantity));
      return;
    }
    if (quantity===before.quantity&&threshold===before.threshold&&unitCost===undefined) throw Error('Stock already matches those values.');
    const low=before.quantity>before.threshold&&quantity<=threshold;
    t.set(movement,{actor,store,product:stock.id,quantity,prior:before.quantity,version:before.version,
      threshold,priorThreshold:before.threshold,reason:reason.trim(),createdAt:serverTimestamp(),
      low});
    if(low)t.set(...importantEvent(db,bid,actor,'stock',id));
    t.update(ref,{quantity,threshold,...cost,version:before.version+1,kind:'count',ref:id,updatedAt:serverTimestamp()});
  });
}
