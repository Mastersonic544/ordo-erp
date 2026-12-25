import { language } from './language.ts';
import { splitVat } from './vat.ts';
import {activity,importantEvent} from './activity.ts';
import { initializeApp,type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  connectFirestoreEmulator, doc, getDocFromCache, getDocFromServer, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, runTransaction, serverTimestamp, collection,
  query, where, limit, orderBy, Timestamp, type Firestore,
} from 'firebase/firestore';

export type Business = {name:string; storeName:string; currency:string; exponent:number; timezone:string; receiptLogo?:string; receiptWidth?:'a4'|'58'|'80'; advanced?:boolean; manufacturing?:boolean; alertStock?:boolean; alertActivity?:boolean; alertOverdue?:boolean; alertDigest?:boolean; credit?:boolean; salesView?:SalesView};
// How items look on the sales screen, chosen in Settings.
export const salesViews=['compact','detailed','photo'] as const;
export type SalesView=(typeof salesViews)[number];
// Shops sell on credit unless the owner turned it off.
export const sellsOnCredit=(business:Business)=>business.credit!==false;
const registerTasks=['sales','customers','quotes'] as const;
export const workerTasks=[...registerTasks,'manufacturing','delivery'] as const;
export type WorkerTask=(typeof workerTasks)[number];
export type WorkerJob='cashier'|'manager'|'manufacturer'|'delivery';
export const workerPresets:Record<WorkerJob,WorkerTask[]>={cashier:[...registerTasks],manager:[...workerTasks],manufacturer:['manufacturing'],delivery:['delivery']};
export type Membership = {role:'owner'|'cashier'; active:boolean; register:string; store?:string; job?:WorkerJob; tasks?:WorkerTask[]; name?:string};
export const canDo=(membership:Membership,task:WorkerTask)=>membership.role==='owner'||(membership.tasks??workerPresets.cashier).includes(task);
export type Product = {id:string; name:string; sku:string; reference?:string; barcode:string; category:string; unit:string; price:number; active:boolean; version:number; vatRateBps?:number; image?:string; createdAt?:Timestamp};
// Rules build the same key, and a document name cannot hold a slash.
export const referenceKey=(reference:string)=>reference.trim().toLowerCase().replaceAll('/','|');
export const productReference=(p:{reference?:string;barcode?:string;sku?:string})=>p.reference?.trim()||p.barcode?.trim()||p.sku?.trim()||'';
export type Stock = {id:string; costRef?:string; quantity:number; threshold:number; version:number};
export type SaleLine = {product:string; costRef?:string; name:string; quantity:number; price:number; productVersion:number; low:boolean; vatRateBps?:number; vatAmount?:number; discount?:number};
export type SaleMethod = 'cash'|'unpaid'|'deposit';
export type Sale = {lines?:SaleLine[]; store?:string; customer?:string; customerId?:string; customerPhone?:string; channel?:PaymentChannel; cash?:number; quoteId?:string; id:string; actor:string; register:string; product:string; name:string; quantity:number; price:number; total:number; currency:string; productVersion:number; method:SaleMethod; received:number; low:boolean; createdAt:Timestamp; syncedAt?:Timestamp};
export const paymentChannels = {cash:'Espèces',card:'Carte bancaire',cheque:'Chèque',draft:'Traite',transfer:'Virement bancaire'} as const;
export type PaymentChannel = keyof typeof paymentChannels;
// A card payment may include a part paid in cash.
export const paymentLabel=(payment:{method:PaymentChannel;cash?:number})=>paymentChannels[payment.method]+(payment.cash?' + '+paymentChannels.cash:'');
export type Payment = {id:string; saleId?:string; actor:string; amount:number; method:PaymentChannel; createdAt:Timestamp; approval:string; sequence?:number; cumulative?:number; tendered?:number; cash?:number};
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
// Set when the app was built for a shop's own server.
export const ownServer=settings?.VITE_ORDO_OWN_SERVER as string|undefined;
export const usingEmulators=!cloudConfig.projectId;
if(!usingEmulators&&!ownServer&&(!cloudConfig.apiKey||!cloudConfig.appId||!cloudConfig.authDomain)) {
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
  // The last known items stay on the device, so a shop can keep selling without a connection.
  const db=initializeFirestore(instance,'indexedDB' in globalThis?{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})}:{});
  if(usingEmulators)connectFirestoreEmulator(db,'127.0.0.1',18080);
  return {auth, db, ready:auth.authStateReady()};
};
export const storeDoc = (db:Firestore, bid:string, group:string, id:string) => doc(db, 'businesses', bid, group, id);
// Google refuses every request once the plan's daily amount is used, so selling moves to the device for a while.
let refusedAt=0;
export const outOfQuota=(error:unknown)=>typeof error==='object'&&!!error&&'code' in error&&error.code==='resource-exhausted';
export const noteRefusal=(error:unknown)=>{
  const refused=outOfQuota(error)||(error as {code?:string})?.code==='unavailable';
  if(refused)refusedAt=Date.now();
  return refused;
};
// Google's library retries a refusal for over a minute. A late success is harmless: the sale keeps its number, so it is never counted twice.
export const within=<T>(work:Promise<T>,seconds:number)=>{
  let timer:ReturnType<typeof setTimeout>;
  return Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{refusedAt=Date.now();reject(Object.assign(Error('Connection lost. Reconnect and retry.'),{code:'unavailable'}));},seconds*1000);})]).finally(()=>clearTimeout(timer));
};
export const serviceRefuses=()=>Date.now()-refusedAt<10*60_000;
export const serviceAnswers=()=>{refusedAt=0;};
export const items = (db:Firestore, bid:string, group:string, actor?:string) => {
  const base = collection(db, 'businesses', bid, group);
  return group === 'products' || group === 'stocks' ? base :
    actor ? query(base, where('actor','==',actor), orderBy('createdAt','desc'),limit(100)) :
    query(base, orderBy('createdAt','desc'),limit(100));
};
// Building a formatter is slow, and lists call this once per row.
const moneyFormats=new Map<string,Intl.NumberFormat>();
export function money(minor:number, b:Business) {
  const key=language()+b.currency+b.exponent;
  let format=moneyFormats.get(key);
  if(!format)moneyFormats.set(key,format=new Intl.NumberFormat(language(), {
    style:'currency', currency:b.currency, minimumFractionDigits:b.exponent, maximumFractionDigits:b.exponent
  }));
  return format.format(minor / 10 ** b.exponent);
}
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

export const maxBasketLines = 5;
export const maxHostedBasketLines = 500;
export const basketLineLimit = usingEmulators ? maxBasketLines : maxHostedBasketLines;
export type BasketLine = Omit<Cart,'id'> & {itemDiscount?:number;itemDiscountBps?:number};
export type Basket = {id:string; lines:BasketLine[]; basketDiscount?:number; basketDiscountBps?:number; customer?:string; customerId?:string; customerPhone?:string; channel?:PaymentChannel; cash?:number; quoteId?:string};
export const saleLines = (sale:Sale):SaleLine[] => sale.lines ?? [sale];
type PricedLine={price:number;quantity:number;discount?:number};
export const discountedLineTotal=(line:PricedLine)=>line.price*line.quantity-(line.discount??0);

function percentDiscount(amount:number,rate:number){
  if(!Number.isInteger(rate)||rate<0||rate>10_000)throw Error('Enter a discount between 0% and 100%.');
  return Number((BigInt(amount)*BigInt(rate)+5000n)/10000n);
}

export function priceBasket(lines:BasketLine[],basketDiscount=0,basketDiscountBps?:number){
  const gross=lines.map(line=>line.price*line.quantity);
  const itemDiscounts=lines.map((line,index)=>line.itemDiscountBps==null
    ?line.itemDiscount??0:percentDiscount(gross[index],line.itemDiscountBps));
  const amounts=gross.map((amount,index)=>{
    const discount=itemDiscounts[index];
    if(!Number.isSafeInteger(discount)||discount<0||discount>amount)throw Error('Item discount exceeds the line amount.');
    return amount-discount;
  });
  const subtotal=amounts.reduce((sum,amount)=>sum+amount,0);
  if(basketDiscountBps!=null)basketDiscount=percentDiscount(subtotal,basketDiscountBps);
  if(!Number.isSafeInteger(basketDiscount)||basketDiscount<0||basketDiscount>subtotal)throw Error('Basket discount exceeds the subtotal.');
  // Allocate the discount proportionally, using cumulative amounts to assign every minor unit exactly once.
  let cumulative=0n;
  let allocated=0;
  const shares=amounts.map(amount=>{
    cumulative+=BigInt(amount);
    const through=subtotal===0?0:Number(cumulative*BigInt(basketDiscount)/BigInt(subtotal));
    const share=through-allocated;
    allocated=through;
    return share;
  });
  return {subtotal,total:subtotal-basketDiscount,discounts:shares.map((share,index)=>share+itemDiscounts[index])};
}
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

// A recorded cost never changes, so each one is asked for once and kept on the device.
const knownCosts=new Map<string,number>();
async function costOf(db:Firestore,bid:string,id:string){
  const ref=storeDoc(db,bid,'stockCosts',id);
  const known=knownCosts.get(ref.path);
  if(known!==undefined)return known;
  const saved=await getDocFromCache(ref).catch(()=>undefined);
  const unitCost=(saved?.exists()?saved:await getDocFromServer(ref)).data()?.unitCost;
  if(!Number.isSafeInteger(unitCost))throw Error('A recorded unit cost is unavailable.');
  knownCosts.set(ref.path,unitCost);
  return unitCost as number;
}
export async function reportProfit(db:Firestore,bid:string,sales:Sale[]) {
  const costed=sales.map(saleLines).filter(lines=>lines.every(line=>line.costRef));
  const lines=costed.flat();
  const missingReceipts=sales.length-costed.length;
  if(missingReceipts>0&&!lines.length)return {amount:null,missingReceipts};
  const refs=[...new Set(lines.flatMap(line=>line.costRef?[line.costRef]:[]))];
  const costs=new Map<string,number>();
  // Small groups leave room for the screen the user opens meanwhile.
  for(let i=0;i<refs.length;i+=20)await Promise.all(refs.slice(i,i+20).map(async id=>costs.set(id,await costOf(db,bid,id))));
  const amount=lines.reduce((profit,line)=>profit+discountedLineTotal(line)-costs.get(line.costRef!)!*line.quantity-(line.vatAmount??0),0);
  return {amount,missingReceipts};
}
export const stockDoc = (db:Firestore,bid:string,store:string,product:string) =>
  store === 'main' ? storeDoc(db,bid,'stocks',product) : doc(db,'businesses',bid,'stores',store,'stocks',product);

async function sellBasketHosted(bid:string,store:string,basket:Basket,method:SaleMethod,received:number,soldAt?:Date) {
  const user=getAuth().currentUser;
  if(!user)throw Error('Sign in to continue.');
  const token=await user.getIdToken();
  const base=location.hostname==='tauri.localhost'?'https://ordo.yassdh544.workers.dev':'';
  const reply=await fetch(base+'/api/checkout',{signal:AbortSignal.timeout(20000),method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({bid,basket,method,received,store,soldAt:soldAt?.toISOString()})})
    .catch(()=>{throw Object.assign(Error('Connection lost. Reconnect and retry.'),{code:'unavailable'});});
  const result=await reply.json().catch(()=>({}));
  if(reply.status===429)throw Object.assign(Error('Quota exceeded.'),{code:'resource-exhausted'});
  if(!reply.ok)throw Error(result.error??'Checkout could not be completed. Retry when connected.');
  return {...result.sale,createdAt:Timestamp.fromDate(new Date(result.sale.createdAt))} as Sale;
}
export async function sellBasket(db:Firestore,bid:string,actor:string,register:string,store:string,currency:string,basket:Basket,method:SaleMethod,received:number,soldAt?:Date) {
  if(!usingEmulators&&basket.lines.length>maxBasketLines)return sellBasketHosted(bid,store,basket,method,received,soldAt);
  // A sale made offline already happened: it keeps its time and price, and may take stock below zero.
  const createdAt=soldAt?Timestamp.fromDate(soldAt):serverTimestamp();
  const ref = storeDoc(db,bid,'sales',basket.id);
  const {total,discounts}=priceBasket(basket.lines,basket.basketDiscount,basket.basketDiscountBps);
  return runTransaction(db,async t => {
    const prior = await t.get(ref);
    if (prior.exists()) {
      const sale = prior.data() as Sale;
      if (basket.quoteId===sale.quoteId&&sale.quoteId===basket.id)return {...sale,id:prior.id};
      if (sale.actor!==actor || sale.register!==register || (sale.store??'main')!==store || sale.method!==method ||
          sale.received!==received || (sale.customer??'')!==(basket.customer??'') || (sale.customerId??'')!==(basket.customerId??'') ||
          (sale.customerPhone??'')!==(basket.customerPhone??'') || (sale.channel??'cash')!==(basket.channel??'cash') || (sale.cash??0)!==(basket.cash??0) || saleLines(sale).length!==basket.lines.length ||
          !saleLines(sale).every((line,i)=>line.product===basket.lines[i].product && line.quantity===basket.lines[i].quantity &&
            line.price===basket.lines[i].price && line.productVersion===basket.lines[i].version && (line.discount??0)===discounts[i]))
        throw Error('This reference already belongs to a different checkout.');
      return {...sale,id:prior.id};
    }
    if (method==='unpaid' && !basket.customer) throw Error('Enter the customer name for an unpaid sale.');
    if (method==='deposit' && !basket.customerId) throw Error('Select or create a customer for this sale.');
    if (!basket.lines.length || basket.lines.length>maxBasketLines || new Set(basket.lines.map(l=>l.product)).size!==basket.lines.length)
      throw Error('Check the items in this basket.');
    const entries = await Promise.all(basket.lines.map(async (line,index) => {
      const stockRef = stockDoc(db,bid,store,line.product);
      const [p,s] = await Promise.all([t.get(storeDoc(db,bid,'products',line.product)),t.get(stockRef)]);
      const product = p.data() as Product | undefined, stock = s.data() as Stock | undefined;
      if (!product || (!soldAt&&(!product.active || product.price!==line.price || product.version!==line.version))) throw Error('Price or product changed. Re-add the item.');
      if (!stock || !Number.isInteger(line.quantity) || line.quantity<1 || line.quantity>999 || (!soldAt&&stock.quantity<line.quantity))
        throw Error('Insufficient current stock.');
      const left = stock.quantity-line.quantity;
      const rate = product.vatRateBps;
      const discount=discounts[index];
      const vat = rate===undefined ? {} : {vatRateBps:rate, vatAmount:splitVat(discountedLineTotal({...line,discount}),'taxIncluded',rate).vat};
      const snapshot:SaleLine = {product:line.product,name:product.name,quantity:line.quantity,price:line.price,
        productVersion:line.version,...(stock.costRef?{costRef:stock.costRef}:{}),...(discount?{discount}:{}),...vat,low:stock.quantity>stock.threshold && left<=stock.threshold};
      return {stockRef,stock,left,snapshot};
    }));
    const lines = entries.map(e=>e.snapshot);
    if (method==='cash' && (!Number.isSafeInteger(received) || received<total || received>100_000_000_000)) throw Error('Check cash received.');
    if (method==='deposit' && (!Number.isSafeInteger(received) || received<0 || received>=total)) throw Error('Check cash received.');
    if (basket.channel&&basket.channel!=='cash'&&received>total)throw Error('The payment exceeds the current balance.');
    if (basket.cash!==undefined&&(basket.channel!=='card'||method!=='cash'||!Number.isSafeInteger(basket.cash)||basket.cash<=0||basket.cash>=total))throw Error('Check cash received.');
    const {costRef: firstCost, vatRateBps: firstRate, vatAmount: firstVat, discount:firstDiscount,...firstLine}=lines[0];
    const data = {...firstLine,low:lines.some(l=>l.low),lines,total,actor,register,store,currency,method,received,customer:basket.customer??'',
      ...(basket.quoteId?{quoteId:basket.quoteId}:{}),
      ...(basket.customerId?{customerId:basket.customerId,customerPhone:basket.customerPhone??''}:{}),
      ...(basket.channel&&basket.channel!=='cash'?{channel:basket.channel}:{}),...(basket.cash?{cash:basket.cash}:{}),createdAt,...(soldAt?{syncedAt:serverTimestamp()}:{})};
    t.set(ref,data);
    if(method==='deposit')t.set(storeDoc(db,bid,'receivableAlerts',basket.id),{actor,createdAt,open:true});
    if(data.low)t.set(...importantEvent(db,bid,actor,'sale',basket.id));
    entries.forEach(({stockRef,stock,left},index)=>t.update(stockRef,{quantity:left,version:stock.version+1,kind:'basket',ref:basket.id,line:index,updatedAt:serverTimestamp()}));
    if ((method==='cash'&&total>0)||(method==='deposit'&&received>0)) t.set(storeDoc(db,bid,'payments',basket.id),
      {actor,amount:method==='cash'?total:received,method:basket.channel??'cash',...(basket.cash?{cash:basket.cash}:{}),approval:'',createdAt});
    // The rules accepted exactly this, so reading it back would only make the customer wait.
    const now=Timestamp.now();
    return {...data,id:basket.id,createdAt:soldAt?createdAt:now,...(soldAt?{syncedAt:now}:{})} as Sale;
  });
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

