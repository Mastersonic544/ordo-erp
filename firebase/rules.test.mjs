import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp, getDocs } from 'firebase/firestore';
import { checkout, propose, redeem, countStock, items, sellBasket, collectCash, addBalancePayment, stockDoc, reportProfit, paidAmount } from '../packages/contracts/model.ts';
import { saveCustomer } from '../packages/contracts/customers.ts';
import { saveQuote } from '../packages/contracts/quotes.ts';

let env, owner, cashier, second;
const tenant = 'atlas';
const ref = (db,group,id,bid=tenant) => doc(db,'businesses',bid,group,id);
const cart = (id,quantity=1) => ({id,product:'coffee',quantity,price:12500,version:1});
const sale = (db,id) => checkout(db,tenant,db===second?'cashier2':'cashier',db===second?'02':'01','TND',cart(id),'unpaid',0);
const data = async (group,id,db=owner) => (await getDoc(ref(db,group,id))).data();

before(async () => {
  env = await initializeTestEnvironment({projectId:'demo-ordo',firestore:{rules:readFileSync(new URL('./firestore.rules',import.meta.url),'utf8')}});
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db,'businesses',tenant),{currency:'TND'});
    await setDoc(doc(db,'businesses','other'),{currency:'TND'});
    for (const [uid, role, register] of [['owner','owner','01'],['cashier','cashier','01'],['cashier2','cashier','02']]) {
      await setDoc(ref(db,'members',uid),{active:true,role,register});
    }
    await setDoc(ref(db,'members','other','other'),{active:true,role:'owner',register:'01'});
    await setDoc(ref(db,'products','coffee'),{name:'Ground coffee',price:12500,version:1,active:true});
    await setDoc(ref(db,'stocks','coffee'),{quantity:6,threshold:5,version:1});
  });
  owner = env.authenticatedContext('owner').firestore();
  cashier = env.authenticatedContext('cashier').firestore();
  second = env.authenticatedContext('cashier2').firestore();
});
after(async () => { await env?.cleanup(); });

test('A01 isolates tenants and prevents self-escalation and unauthorized profile access', async () => {
  await assertFails(getDoc(doc(cashier,'businesses','other')));
  await assertFails(setDoc(ref(cashier,'members','cashier'),{role:'owner',active:true}));
  await assertFails(getDoc(ref(cashier,'members','owner')));
  await assertFails(setDoc(ref(owner,'stocks','coffee','other'),{quantity:100}));
});

test('A02–A05 checkout is atomic, retries are idempotent, and crossing is emitted once', async () => {
  await checkout(cashier,tenant,'cashier','01','TND',cart('cash'),'cash',15000);
  await checkout(cashier,tenant,'cashier','01','TND',cart('cash'),'cash',15000);
  assert.equal((await data('stocks','coffee')).quantity,5);
  assert.equal((await data('payments','cash')).amount,12500);
  assert.equal((await data('sales','cash')).low,true);
  await assertFails(getDoc(ref(second,'sales','cash')));
  await assertFails(updateDoc(ref(cashier,'sales','cash'),{total:1}));
  await assertFails(deleteDoc(ref(owner,'payments','cash')));
  await assertFails(updateDoc(ref(owner,'stocks','coffee'),{quantity:50}));
  await assertFails(setDoc(ref(cashier,'sales','orphan'),{...await data('sales','cash'),createdAt:serverTimestamp()}));
  const batch = writeBatch(cashier);
  batch.set(ref(cashier,'sales','fraud'),{...await data('sales','cash'),price:1,total:1,method:'unpaid',received:0,low:false,createdAt:serverTimestamp()});
  batch.update(ref(cashier,'stocks','coffee'),{quantity:4,version:3,kind:'sale',ref:'fraud',updatedAt:serverTimestamp()});
  await assertFails(batch.commit());
  assert.equal((await data('stocks','coffee')).quantity,5);
  await sale(cashier,'credit');
  assert.equal((await data('sales','credit')).low,false);
  assert.equal((await getDocs(items(cashier,tenant,'sales','cashier'))).size,2);
});

test('legacy approval codes cannot be issued or redeemed', async () => {
  const receipt={id:'credit',...await data('sales','credit')};
  await assertFails(propose(cashier,tenant,receipt,1,'Cash received'));
  await assertFails(setDoc(ref(owner,'approvalGrants','credit_1'),{code:'AAAAAAAAAAAAAAAA'}));
  await assertFails(redeem(cashier,tenant,{id:'credit_1',sale:'credit',actor:'cashier',amount:12500},'AAAAAAAAAAAAAAAA'));
});
 
test('A03/A10 concurrent registers cannot oversell, stale counts fail', async () => {
  const stock = {id:'coffee',...await data('stocks','coffee')};
  const result=await Promise.allSettled([
    checkout(cashier,tenant,'cashier','01','TND',cart('race1',3),'unpaid',0),
    checkout(second,tenant,'cashier2','02','TND',cart('race2',3),'unpaid',0)
  ]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(countStock(owner,tenant,'owner',stock,7,'Physical recount','count1'),/Stock changed/);
  const fresh = {id:'coffee', ...await data('stocks','coffee')};
  await countStock(owner,tenant,'owner',fresh,7,'Physical recount','count2');
  assert.equal((await data('stockCounts','count2')).prior,stock.quantity-3);
  assert.equal((await data('stocks','coffee')).quantity,7);
});

test('A12 membership revocation blocks subsequent writes', async () => {
  await env.withSecurityRulesDisabled(c => updateDoc(ref(c.firestore(),'members','cashier'),{active:false}));
  await assertFails(sale(cashier,'revoked'));
});

test('basket checkout scopes stock by store, commits four distinct lines, and collects due payments without a code', async () => {
  await setDoc(ref(owner,'stores','branch'),{name:'Branch'});
  await setDoc(ref(owner,'members','cashier2'),{role:'cashier',active:true,store:'branch',register:'02',email:'cashier2@ordo.test'});
  const products = ['card','bag','wrap','frame'].map(product=>({product,quantity:1,price:1000,version:1}));
  for(const {product} of products){
    await setDoc(ref(owner,'products','sku_'+product.toUpperCase()),{name:product,sku:product.toUpperCase(),version:1,price:1000,active:true,barcode:'',category:'Gift',unit:'each'});
    await setDoc(stockDoc(owner,tenant,'branch','sku_'+product.toUpperCase()),{quantity:2,threshold:1,version:1});
  }
  const lines = products.map(line=>({...line,product:'sku_'+line.product.toUpperCase()}));
  const main = await data('stocks','coffee');
  await assertFails(getDoc(stockDoc(cashier,tenant,'branch',lines[0].product)));
  await assertFails(getDoc(stockDoc(second,tenant,'main','coffee')));
  await assertFails(setDoc(ref(second,'stores','forged'),{name:'No'}));
  await assertFails(setDoc(ref(second,'products','sku_FORGED'),{name:'No'}));
  await assertFails(sellBasket(second,tenant,'cashier2','02','main','TND',{id:'wrong-store',lines:[cart('x')]},'cash',12500));
  const cartInput = {id:'basket-four',lines,customer:'Test customer'};
  const receipt = await sellBasket(second,tenant,'cashier2','02','branch','TND',cartInput,'cash',5000);
  assert.equal(receipt.total,4000);
  assert.equal(receipt.lines.length,4);
  assert.ok(receipt.lines.every(l=>l.low));
  assert.equal((await sellBasket(second,tenant,'cashier2','02','branch','TND',cartInput,'cash',5000)).id,receipt.id);
  assert.deepEqual(await data('stocks','coffee'),main);
  assert.equal((await getDoc(stockDoc(second,tenant,'branch',lines[0].product))).data().quantity,1);
  await assertFails(getDoc(ref(cashier,'sales',receipt.id)));
  const unpaid = await sellBasket(second,tenant,'cashier2','02','branch','TND',{...cartInput,id:'basket-unpaid'},'unpaid',0);
  await assertFails(collectCash(cashier,tenant,unpaid,'cashier'));
  await collectCash(second,tenant,unpaid,'cashier2');
  await collectCash(second,tenant,unpaid,'cashier2');
  assert.equal((await data('payments',unpaid.id)).recordedBy,'cashier2');
  assert.equal((await data('payments',unpaid.id)).amount,4000);
  const barcode = writeBatch(owner);
  barcode.set(ref(owner,'products','sku_BOOK'),{name:'Gift book',sku:'BOOK',barcode:'GiftBook',category:'Gift',unit:'each',price:2400,active:true,version:1});
  barcode.set(ref(owner,'barcodes','giftbook'),{product:'sku_BOOK'});
  barcode.set(stockDoc(owner,tenant,'branch','sku_BOOK'),{quantity:3,threshold:1,version:1});
  await barcode.commit();
  await updateDoc(ref(owner,'products','sku_BOOK'),{price:2500,version:2});
  await assertFails(updateDoc(ref(cashier,'products','sku_BOOK'),{price:1,version:3}));
  const count = writeBatch(owner);
  count.set(ref(owner,'stockCounts','branch-count'),{actor:'owner',product:'sku_BOOK',store:'branch',quantity:1,prior:3,version:1,reason:'Opening count',low:true,createdAt:serverTimestamp()});
  count.update(stockDoc(owner,tenant,'branch','sku_BOOK'),{quantity:1,version:2,kind:'count',ref:'branch-count',updatedAt:serverTimestamp()});
  await count.commit();
  assert.equal((await getDoc(stockDoc(second,tenant,'branch','sku_BOOK'))).data().quantity,1);
  const branchStock = {id:'sku_BOOK',...(await getDoc(stockDoc(owner,tenant,'branch','sku_BOOK'))).data()};
  await countStock(owner,tenant,'owner',branchStock,1,'Seasonal reorder threshold','threshold-change','branch',2);
  assert.equal((await data('stockCounts','threshold-change')).priorThreshold,1);
  assert.equal((await getDoc(stockDoc(second,tenant,'branch','sku_BOOK'))).data().threshold,2);
  await assertFails(updateDoc(stockDoc(second,tenant,'branch','sku_BOOK'),{threshold:999}));
  const ownerSale=await sellBasket(owner,tenant,'owner','01','branch','TND',
    {id:'owner-branch',lines:[{product:'sku_BOOK',quantity:1,price:2500,version:2}]},'cash',2500);
  assert.equal(ownerSale.store,'branch');

});


test('private stock costs are saved and sale references remain tied to the recorded cost', async () => {
  const original = {id:'coffee', ...await data('stocks','coffee')};
  await countStock(owner,tenant,'owner',original,original.quantity,'Record supplier cost','cost-original','main',original.threshold,4250);
  const costed = {id:'coffee', ...await data('stocks','coffee')};
  assert.equal(costed.costRef,'cost-original');
  await assertFails(getDoc(ref(cashier,'stockCosts','cost-original')));
  await assertFails(updateDoc(ref(owner,'stockCosts','cost-original'),{unitCost:1}));
  const sold = await sellBasket(owner,tenant,'owner','01','main','TND',
    {id:'costed-sale',lines:[{product:'coffee',quantity:2,price:12500,version:1}]},'cash',25000);
  assert.equal(sold.lines[0].costRef,'cost-original');
  const current = {id:'coffee', ...await data('stocks','coffee')};
  await countStock(owner,tenant,'owner',current,current.quantity,'New supplier price','cost-next','main',current.threshold,6000);
  assert.deepEqual(await reportProfit(owner,tenant,[sold]),{amount:16500,missingReceipts:0});
  const uncosted={id:'credit',...await data('sales','credit')};
  assert.deepEqual(await reportProfit(owner,tenant,[uncosted]),{amount:null,missingReceipts:1});
  assert.deepEqual(await reportProfit(owner,tenant,[sold,uncosted]),{amount:16500,missingReceipts:1});
  const batch = writeBatch(owner);
  // A properly formed transaction with a stale cost reference must be denied.
  const {id:unused, ...record}=sold;
  batch.set(ref(owner,'sales','false-cost'),{...record,lines:[{...sold.lines[0],costRef:'cost-original'}],method:'unpaid',received:0,customer:'Demo',
    low:false,createdAt:serverTimestamp()});
  batch.update(ref(owner,'stocks','coffee'),{quantity:current.quantity-2,version:current.version+2,kind:'basket',ref:'false-cost',line:0,updatedAt:serverTimestamp()});
  await assertFails(batch.commit());
});


test('a newly assigned cashier can sell at their store and loses access when disabled', async () => {
  const member={role:'cashier',active:true,store:'branch',register:'03',email:'demo-register@ordo.test'};
  await setDoc(ref(owner,'members','demo-register'),member);
  const assigned=env.authenticatedContext('demo-register').firestore();
  assert.equal((await getDoc(ref(assigned,'stores','branch'))).data().name,'Branch');
  await assertFails(getDocs(collection(assigned,'businesses',tenant,'stores')));
  await assertFails(getDocs(collection(assigned,'businesses',tenant,'members')));
  await assertFails(getDoc(ref(assigned,'stockCosts','cost-original')));
  await assertFails(getDoc(ref(assigned,'sales','owner-branch')));
  await assertFails(setDoc(ref(assigned,'members','demo-register'),{...member,role:'owner'}));
  const item='sku_BOOK';
  await countStock(owner,tenant,'owner',{id:item,...(await getDoc(stockDoc(owner,tenant,'branch',item))).data()},4,'Restock for access test','access-test','branch');
  const lines=[{product:item,quantity:1,price:2500,version:2}];
  const receipt=await sellBasket(assigned,tenant,'demo-register','03','branch','TND',
    {id:'assigned-cashier',lines},'cash',2500);
  assert.equal(receipt.store,'branch');
  await updateDoc(ref(owner,'members','demo-register'),{active:false});
  await assertFails(getDoc(ref(assigned,'sales','assigned-cashier')));
  await assertFails(sellBasket(assigned,tenant,'demo-register','03','branch','TND',
    {id:'disabled-cashier',lines},'cash',2500));
});

test('checkout snapshots TVA, protects the original rate, and rejects a forged tax amount', async () => {
  const id='sku_TAX';
  const product=ref(owner,'products',id);
  const branch='branch';
  await setDoc(product,{name:'Gift',sku:'TAX',barcode:'',category:'Gift',unit:'each',price:11900,active:true,version:1,vatRateBps:1900});
  const initial=writeBatch(owner);
  initial.set(ref(owner,'stockCosts','tax-cost'),{product:id,store:branch,unitCost:5000});
  initial.set(stockDoc(owner,tenant,branch,id),{quantity:5,threshold:0,version:1,costRef:'tax-cost'});
  await initial.commit();
  const receipt=await sellBasket(second,tenant,'cashier2','02',branch,'TND',
    {id:'taxed-receipt',lines:[{product:id,quantity:2,price:11900,version:1}]},'cash',23800);
  assert.equal(receipt.total,23800);
  assert.equal(receipt.lines[0].vatRateBps,1900);
  assert.equal(receipt.lines[0].vatAmount,3800);
  assert.deepEqual(await reportProfit(owner,tenant,[receipt]),{amount:10000,missingReceipts:0});
  await assertFails(updateDoc(ref(second,'products',id),{vatRateBps:0,version:2}));

  const {id:unused,...record}=receipt;
  const batch=writeBatch(second);
  batch.set(ref(second,'sales','forged-tax'),{...record,
    lines:[{...receipt.lines[0],vatAmount:0}],method:'unpaid',received:0,customer:'Test',createdAt:serverTimestamp()});
  batch.update(stockDoc(second,tenant,branch,id),{quantity:1,version:3,kind:'basket',ref:'forged-tax',line:0,updatedAt:serverTimestamp()});
  await assertFails(batch.commit());

  await updateDoc(product,{vatRateBps:1725,version:2});
  const reloaded=await data('sales',receipt.id);
  assert.equal(reloaded.lines[0].vatRateBps,1900);
  const next=await sellBasket(second,tenant,'cashier2','02',branch,'TND',
    {id:'custom-tva',lines:[{product:id,quantity:1,price:11900,version:2}],customer:'Test'},'unpaid',0);
  assert.equal(next.lines[0].vatRateBps,1725);
  assert.equal(next.lines[0].vatAmount,1751);
});

test('advanced checkout requires registered customers, records exact deposits and separates quotes from stock', async () => {
  await updateDoc(doc(owner,'businesses',tenant),{name:'Gift Shop',advanced:true,receiptWidth:'58'});
  await assertFails(updateDoc(doc(second,'businesses',tenant),{advanced:false}));
  const branch='branch';
  const customer=await saveCustomer(second,tenant,branch,'Order Customer',{phone:'12345678',address:'',notes:''},undefined,'cashier2');
  await assert.rejects(saveCustomer(second,tenant,branch,' order customer '),/already in use/);
  await assertFails(getDoc(ref(second,'customerDetails',customer.id)));
  assert.equal((await data('customerDetails',customer.id)).phone,'12345678');
  const renamed=await saveCustomer(owner,tenant,branch,'Order Customer 2',{phone:'12345678',address:'Tunis',notes:''},customer);
  assert.equal(renamed.id,customer.id);
  const product='sku_BOOK';
  const lines=[];
  for(const id of ['sku_CARD','sku_BAG','sku_WRAP',product]){
    const item=await data('products',id);
    const stockRef=stockDoc(owner,tenant,branch,id);
    const stock=(await getDoc(stockRef)).data();
    await countStock(owner,tenant,'owner',{id,...stock},10,'Advanced checkout test','advanced-'+id,branch);
    lines.push({product:id,quantity:1,price:item.price,version:item.version});
  }
  const total=lines.reduce((sum,line)=>sum+line.price,0);
  const stock=stockDoc(second,tenant,branch,product);
  await assertFails(sellBasket(second,tenant,'cashier2','02',branch,'TND',{id:'anonymous-advance',lines},'cash',total));
  const basket={id:'advanced-deposit',lines,customer:renamed.name,customerId:renamed.id,customerPhone:'12345678'};
  const quote=await saveQuote(second,tenant,'cashier2',branch,'TND',{...basket,id:'advanced-quote'},0);
  assert.equal(quote.total,total);
  assert.equal(quote.proposedDeposit,0);
  assert.equal((await getDoc(stock)).data().quantity,10);
  const sale=await sellBasket(second,tenant,'cashier2','02',branch,'TND',basket,'deposit',1000);
  assert.equal((await data('payments',sale.id)).amount,1000);
  assert.equal(paidAmount(sale,[]),1000);
  assert.equal((await getDoc(stock)).data().quantity,9);
  await collectCash(second,tenant,sale,'cashier2');
  await collectCash(second,tenant,sale,'cashier2');
  const settlement={id:sale.id+'_balance',...await data('payments',sale.id+'_balance')};
  assert.equal(settlement.amount,total-1000);
  assert.equal(paidAmount(sale,[settlement]),total);
  const zero=await sellBasket(second,tenant,'cashier2','02',branch,'TND',{...basket,id:'zero-deposit'},'deposit',0);
  assert.equal(await data('payments',zero.id),undefined);
  assert.equal((await data('receivableAlerts',zero.id)).open,true);
  await addBalancePayment(second,tenant,zero,'cashier2',500,'transfer','first-installment');
  await addBalancePayment(second,tenant,zero,'cashier2',500,'transfer','first-installment');
  const first={id:'first-installment',...await data('payments','first-installment')};
  assert.equal(first.sequence,1);
  assert.equal(paidAmount(zero,[first]),500);
  await assertFails(collectCash(second,tenant,zero,'cashier2'));
  await addBalancePayment(second,tenant,zero,'cashier2',total+100,'cash','final-installment');
  const final=await data('payments','final-installment');
  assert.equal(final.amount,total-500);
  assert.equal(final.tendered-final.amount,600);
  assert.equal(final.cumulative,total);
  assert.equal((await data('receivableAlerts',zero.id)).open,false);
  await setDoc(ref(owner,'productPrivate',product),{supplier:'Example supplier'});
  await assertFails(getDoc(ref(second,'productPrivate',product)));
  await assertFails(getDocs(collection(second,'businesses',tenant,'activity')));
  await updateDoc(ref(owner,'members','cashier2'),{tasks:['customers']});
  await assertFails(sellBasket(second,tenant,'cashier2','02',branch,'TND',{...basket,id:'worker-sale-denied'},'deposit',0));
  await assertFails(saveQuote(second,tenant,'cashier2',branch,'TND',{...basket,id:'worker-quote-denied'},0));
  await saveCustomer(second,tenant,branch,'Authorized Customer',undefined,undefined,'cashier2');
  await updateDoc(ref(owner,'members','cashier2'),{tasks:[]});
  await assert.rejects(saveCustomer(second,tenant,branch,'Unauthorized Customer'));
});
