import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp, getDocs, query, where } from 'firebase/firestore';
import { checkout, propose, redeem, countStock, items, sellBasket, collectCash, addBalancePayment, stockDoc, reportProfit, paidAmount, priceBasket, discountedLineTotal } from '../packages/contracts/model.ts';
import { saveCustomer } from '../packages/contracts/customers.ts';
import { convertQuote,saveQuote } from '../packages/contracts/quotes.ts';
import { csvImportId,readTemplate } from '../packages/contracts/csv.ts';
import { addMaterialEntry,addStockEntry,materialEntry,materialHeaders,nextCode,oldStockHeaders,resetStock,stockSnapshot,stockEntry,stockHeaders } from '../packages/contracts/inventory.ts';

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

// Every item owns its reference.
function newProduct(id,data){
  const batch=writeBatch(owner);
  batch.set(ref(owner,'references',data.sku.toLowerCase()),{product:id});
  batch.set(ref(owner,'products',id),{...data,reference:data.sku,createdAt:serverTimestamp()});
  return batch.commit();
}

import {clockTotals,hoursLabel,punch,readClock} from '../packages/contracts/clock.ts';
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

test('basket checkout scopes stock by store, commits five distinct lines, and collects due payments without a code', async () => {
  await setDoc(ref(owner,'stores','branch'),{name:'Branch'});
  await setDoc(ref(owner,'members','cashier2'),{role:'cashier',active:true,store:'branch',register:'02',email:'cashier2@ordo.test'});
  const products = ['card','bag','wrap','frame','ribbon'].map(product=>({product,quantity:1,price:1000,version:1}));
  for(const {product} of products){
    await newProduct('sku_'+product.toUpperCase(),{name:product,sku:product.toUpperCase(),version:1,price:1000,active:true,barcode:'',category:'Gift',unit:'each'});
    await setDoc(stockDoc(owner,tenant,'branch','sku_'+product.toUpperCase()),{quantity:2,threshold:1,version:1});
  }
  const lines = products.map(line=>({...line,product:'sku_'+line.product.toUpperCase()}));
  const main = await data('stocks','coffee');
  await assertFails(getDoc(stockDoc(cashier,tenant,'branch',lines[0].product)));
  await assertFails(getDoc(stockDoc(second,tenant,'main','coffee')));
  await assertFails(setDoc(ref(second,'stores','forged'),{name:'No'}));
  await assertFails(setDoc(ref(second,'products','sku_FORGED'),{name:'No'}));
  await assertFails(sellBasket(second,tenant,'cashier2','02','main','TND',{id:'wrong-store',lines:[cart('x')]},'cash',12500));
  const cartInput = {id:'basket-five',lines,customer:'Test customer'};
  const receipt = await sellBasket(second,tenant,'cashier2','02','branch','TND',cartInput,'cash',5000);
  assert.equal(receipt.total,5000);
  assert.equal(receipt.lines.length,5);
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
  assert.equal((await data('payments',unpaid.id)).amount,5000);
  const barcode = writeBatch(owner);
  barcode.set(ref(owner,'references','book'),{product:'sku_BOOK'});
  barcode.set(ref(owner,'products','sku_BOOK'),{name:'Gift book',sku:'BOOK',reference:'BOOK',createdAt:serverTimestamp(),barcode:'GiftBook',category:'Gift',unit:'each',price:2400,active:true,version:1});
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
  await newProduct(id,{name:'Gift',sku:'TAX',barcode:'',category:'Gift',unit:'each',price:11900,active:true,version:1,vatRateBps:1900});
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
  for(const id of ['sku_CARD','sku_BAG','sku_WRAP',product,'sku_RIBBON']){
    const item=await data('products',id);
    const stockRef=stockDoc(owner,tenant,branch,id);
    const stock=(await getDoc(stockRef)).data();
    await countStock(owner,tenant,'owner',{id,...stock},10,'Advanced checkout test','advanced-'+id,branch);
    lines.push({product:id,quantity:1,price:item.price,version:item.version});
  }
  const total=lines.reduce((sum,line)=>sum+line.price,0);
  const stock=stockDoc(second,tenant,branch,product);
  await assert.rejects(sellBasket(second,tenant,'cashier2','02',branch,'TND',{id:'anonymous-credit',lines},'deposit',0),/customer/);
  const basket={id:'advanced-deposit',lines,customer:renamed.name,customerId:renamed.id,customerPhone:'12345678'};
  const quote=await saveQuote(second,tenant,'cashier2',branch,'TND',{...basket,id:'advanced-quote'},0);
  assert.equal(quote.total,total);
  assert.equal(quote.proposedDeposit,0);
  assert.equal((await getDoc(stock)).data().quantity,10);
  await assertFails(convertQuote(cashier,tenant,'cashier','01',quote,0,'cash'));
  const converted=await convertQuote(second,tenant,'cashier2','02',quote,0,'cash');
  assert.equal(converted.quoteId,quote.id);
  await convertQuote(second,tenant,'cashier2','02',quote,1000,'cash');
  assert.equal((await getDoc(stock)).data().quantity,9);
  assert.equal(await data('payments',converted.id),undefined);
  const sale=await sellBasket(second,tenant,'cashier2','02',branch,'TND',basket,'deposit',1000);
  assert.equal((await data('payments',sale.id)).amount,1000);
  assert.equal(paidAmount(sale,[]),1000);
  assert.equal((await getDoc(stock)).data().quantity,8);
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
  const discounted=await saveQuote(second,tenant,'cashier2',branch,'TND',{
    ...basket,id:'five-lines-discounted',basketDiscount:7,lines:lines.map(line=>({...line,itemDiscount:100})),
  },0);
  const discountedSale=await convertQuote(second,tenant,'cashier2','02',discounted,0,'cash');
  assert.equal(discountedSale.total,total-(lines.length*100+7));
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

test('a manufacturer posts a mixed-unit run only at their assigned store',async()=>{
  await updateDoc(doc(owner,'businesses',tenant),{name:'Gift Shop',advanced:true,manufacturing:true});
  const user='maker1',product='sku_BATCH_TEST',store='main';
  await setDoc(ref(owner,'members',user),{role:'cashier',job:'manufacturer',email:'maker@example.test',active:true,store,register:'M1',tasks:['manufacturing']});
  const maker=env.authenticatedContext(user).firestore();
  await newProduct(product,{name:'Test packets',sku:'BATCH_TEST',barcode:'',category:'',unit:'each',price:100,active:true,version:1});
  for(const [id,name,unit,cost,quantity,customUnit] of [
    ['test_sugar','Test sugar','kg',2400,3000,undefined],['test_paper','Test paper','custom',4200,2000,'spool'],
  ]){
    const batch=writeBatch(owner);
    batch.set(ref(owner,'activity',id+'_received'),{actor:'owner',kind:'Material received',label:name,store,change:quantity,createdAt:serverTimestamp()});
    batch.set(ref(owner,'rawMaterials',id),{name,unit,cost,quantity,store,supplier:'Demo',event:id+'_received',...(customUnit?{customUnit}:{})});
    await batch.commit();
  }
  const run='test-mixed-run';
  const inputs=[
    {id:'test_sugar',name:'Test sugar',unit:'kg',cost:2400,used:1000,scrap:100},
    {id:'test_paper',name:'Test paper',unit:'custom',customUnit:'spool',cost:4200,used:1000,scrap:0},
  ];
  function post(db,cost){
    const batch=writeBatch(db);
    batch.set(ref(db,'productionRuns',run),{actor:user,store,inputs,product,output:'Test packets',quantity:100,note:'',createdAt:serverTimestamp()});
    batch.update(ref(db,'rawMaterials','test_sugar'),{quantity:2000,event:run});
    batch.update(ref(db,'rawMaterials','test_paper'),{quantity:1000,event:run});
    batch.set(ref(db,'stockCosts',run),{product,store,unitCost:cost});
    batch.set(stockDoc(db,tenant,store,product),{quantity:100,threshold:0,version:1,costRef:run});
    batch.set(ref(db,'activity',run),{actor:user,kind:'Production completed',label:'Test packets',store,change:100,createdAt:serverTimestamp()});
    return batch.commit();
  }
  await assertFails(post(cashier,66));
  await assertFails(post(maker,99));
  await assertFails(getDocs(collection(maker,'businesses',tenant,'suppliers')));
  await post(maker,66);
  assert.equal(await data('rawMaterials','test_sugar').then(row=>row.quantity),2000);
  assert.equal((await data('productionRuns',run)).inputs[0].scrap,100);
  assert.equal((await getDoc(stockDoc(owner,tenant,store,product))).data().quantity,100);
});

test('line and basket discounts carry through a quote, TVA, payment, and profit',async()=>{
  const bid='discount-test';
  const member=ref(owner,'members','owner',bid);
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'businesses',bid),{currency:'TND',advanced:true});
    await setDoc(ref(db,'members','owner',bid),{active:true,role:'owner',register:'01'});
    for(const [id,price,vatRateBps] of [['a',11900,1900],['b',10700,700]]){
      await setDoc(ref(db,'products',id,bid),{name:id,price,vatRateBps,version:1,active:true});
      await setDoc(ref(db,'stocks',id,bid),{quantity:10,threshold:0,version:1,costRef:id});
      await setDoc(ref(db,'stockCosts',id,bid),{store:'main',product:id,unitCost:1000});
    }
  });
  assert.equal((await getDoc(member)).exists(),true);
  const customer=await saveCustomer(owner,bid,'main','Discount Customer');
  const lines=[{product:'a',quantity:2,price:11900,version:1,itemDiscount:3800},{product:'b',quantity:1,price:10700,version:1}];
  const basket={id:'discounted',lines,basketDiscountBps:1000,customer:customer.name,customerId:customer.id};
  assert.deepEqual(priceBasket(lines,3070),{subtotal:30700,total:27630,discounts:[5800,1070]});
  assert.deepEqual(priceBasket(lines,0,1000),priceBasket(lines,3070));
  assert.equal(priceBasket([{...lines[0],quantity:1,itemDiscountBps:1250}]).total,10412);
  assert.equal(priceBasket([{...lines[0],quantity:2,itemDiscountBps:1250}]).total,20825);
  assert.throws(()=>priceBasket(lines,0,10001),/0% and 100%/);
  assert.throws(()=>priceBasket(lines,30701),/exceeds/);
  const quote=await saveQuote(owner,bid,'owner','main','TND',basket,0);
  const {id,createdAt,...quoteFields}=quote;
  await assertFails(setDoc(ref(owner,'quotes','invalid-allocation',bid),{
    ...quoteFields,total:100,createdAt:serverTimestamp(),
  }));
  const sale=await convertQuote(owner,bid,'owner','01',quote,27630,'cash');
  assert.equal(sale.total,27630);
  assert.deepEqual(sale.lines.map(discountedLineTotal),[18000,9630]);
  assert.deepEqual(sale.lines.map(line=>line.vatAmount),[2874,630]);
  assert.equal((await getDoc(ref(owner,'payments',sale.id,bid))).data().amount,27630);
  assert.equal((await reportProfit(owner,bid,[sale])).amount,21126);
  const free=await sellBasket(owner,bid,'owner','01','main','TND',{
    ...basket,id:'free-basket',lines:[{...lines[0],quantity:1,itemDiscountBps:10000}],basketDiscountBps:undefined,
  },'cash',0);
  assert.equal(free.total,0);
  assert.equal((await getDoc(ref(owner,'payments',free.id,bid))).exists(),false);
});

test('Delivery workers only see their assignments and can move them through valid statuses',async()=>{
  const workerId='delivery-one';
  const member=ref(owner,'members',workerId);
  const record={role:'cashier',job:'delivery',name:'Test Courier',email:'delivery@example.test',active:true,store:'main',register:'D1',tasks:['delivery']};
  await setDoc(member,record);
  await setDoc(ref(owner,'members','delivery-two'),{...record,name:'Other Courier',email:'other-delivery@example.test',register:'D2'});
  const worker=env.authenticatedContext(workerId).firestore();
  const other=env.authenticatedContext('delivery-two').firestore();
  const initial={store:'main',assignee:workerId,assigneeName:record.name,customer:'Test recipient',phone:'',
    address:'Example address',saleId:'',scheduled:'2026-12-13',status:'pending',
    createdBy:'owner',updatedBy:'owner',createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
  await setDoc(ref(owner,'deliveries','delivery-test'),initial);
  await assertFails(setDoc(ref(owner,'deliveries','bad-worker'),{...initial,assignee:'cashier'}));
  await assertFails(getDoc(ref(other,'deliveries','delivery-test')));
  await assertFails(getDocs(collection(worker,'businesses',tenant,'deliveries')));
  const mine=query(collection(worker,'businesses',tenant,'deliveries'),where('store','==','main'),where('assignee','==',workerId));
  assert.equal((await getDocs(mine)).size,1);
  await assertFails(getDoc(ref(worker,'products','coffee')));
  await assertFails(getDoc(ref(worker,'sales','cash')));
  const delivery=ref(worker,'deliveries','delivery-test');
  const edit=status=>updateDoc(delivery,{status,updatedBy:workerId,updatedAt:serverTimestamp()});
  await assertFails(edit('delivered'));
  await assertFails(edit('cancelled'));
  await assertFails(updateDoc(delivery,{address:'Different address'}));
  await edit('out');
  await edit('delivered');
  await assertFails(edit('out'));
  assert.equal((await data('deliveries','delivery-test')).status,'delivered');
  await updateDoc(member,{tasks:[]});
  await assertFails(getDocs(mine));
});

test('CSV templates preserve Excel row numbers and import valid stock and material rows once',async()=>{
  const csv='\uFEFF'+stockHeaders.join(';')+'\r\n"=""0070""";"Tea; \u00e9dition";Drinks;;2,500;1,250;19;3;0;\r\nR/1;;Food;NULL;NULL;1;0;5;1;001234567890\r\n';
  const [row,missing]=readTemplate(csv,stockHeaders);
  assert.equal(row.line,2);
  assert.equal(missing.line,3);
  const incomplete=stockEntry(missing.cells,3);
  assert.equal(incomplete.name,'');
  assert.equal(incomplete.price,0);
  assert.equal(incomplete.supplier,'');
  assert.equal(incomplete.barcode,'001234567890');
  await addStockEntry(owner,tenant,'owner','main',incomplete,'draftcsv');
  const draft=doc(owner,'businesses',tenant,'products','sku_DRAFTCSV');
  assert.equal((await getDoc(draft)).data().active,false);
  await assertFails(updateDoc(draft,{active:true,version:2}));
  await assert.rejects(addStockEntry(owner,tenant,'owner','main',incomplete,'duplicatecsv'),/already belongs/);
  await updateDoc(draft,{name:'Fixed',price:1000,active:true,version:2});
  assert.throws(()=>readTemplate('different;header',stockHeaders),/header/);
  assert.throws(()=>readTemplate(stockHeaders.join(',')+'\n"unfinished',stockHeaders),/Line 2/);
  const item=stockEntry(row.cells,3);
  assert.equal(item.name,'Tea; \u00e9dition');
  assert.equal(item.price,2500);
  assert.equal(item.reference,'0070');
  assert.throws(()=>stockEntry(['','No reference','','','1','1','0','1','0',''],3),/reference: required/);
  assert.equal(readTemplate(oldStockHeaders.join(';')+'\nOld;;;1;1;0;1;0;;77',oldStockHeaders)[0].cells.at(-1),'77');
  assert.equal(item.unitCost,1250);
  const itemId=await csvImportId('main',item);
  await assertFails(addStockEntry(cashier,tenant,'cashier','main',item,itemId));
  assert.equal(await addStockEntry(owner,tenant,'owner','main',item,itemId),true);
  assert.equal(await addStockEntry(owner,tenant,'owner','main',item,itemId),false);
  const stock=(await getDoc(stockDoc(owner,tenant,'main','sku_'+itemId.toUpperCase()))).data();
  assert.equal(stock.quantity,3);
  assert.equal((await data('products','sku_'+itemId.toUpperCase())).reference,'0070');
  assert.equal((await data('stockCosts',stock.costRef)).unitCost,1250);
  const [material]=readTemplate(materialHeaders.join(',')+'\n"Import ""sample""",,kg,,2.850,5.120\n',materialHeaders);
  const entry=materialEntry(material.cells,3);
  assert.equal(entry.quantity,5120);
  assert.throws(()=>materialEntry(['Raw sample','','custom','','1','5'],3),/custom_unit: required/);
  const materialId=await csvImportId('main',entry);
  await assertFails(addMaterialEntry(cashier,tenant,'cashier','main',entry,materialId));
  assert.equal(await addMaterialEntry(owner,tenant,'owner','main',entry,materialId),true);
  assert.equal(await addMaterialEntry(owner,tenant,'owner','main',entry,materialId),false);
  assert.equal((await data('rawMaterials',materialId)).quantity,5120);
});

test('managers add, rename, and rebarcode store items without owner-only access', async () => {
  const managerId='manager-one';
  await setDoc(ref(owner,'members',managerId),{role:'cashier',job:'manager',name:'Store manager',email:'manager@ordo.test',active:true,store:'branch',register:'M1',tasks:['sales','customers','quotes','manufacturing','delivery']});
  const manager=env.authenticatedContext(managerId).firestore();
  const entry=stockEntry(['MGR/1','Manager item','Gift','First supplier','2.500','1.000','19','3','1','MGR-001'],3);
  await assertFails(addStockEntry(second,tenant,'cashier2','branch',entry,'manager-create'));
  await assertFails(addStockEntry(manager,tenant,managerId,'main',entry,'manager-main'));
  assert.equal(await addStockEntry(manager,tenant,managerId,'branch',entry,'manager-create'),true);
  const id='sku_MANAGER-CREATE';
  assert.equal((await data('products',id)).name,'Manager item');
  assert.equal((await data('barcodes','mgr-001')).product,id);
  const product=await data('products',id);
  const edit=writeBatch(manager);
  edit.set(ref(manager,'barcodes','mgr-002'),{product:id});
  edit.delete(ref(manager,'barcodes','mgr-001'));
  edit.update(ref(manager,'products',id),{name:'Renamed by manager',barcode:'MGR-002',version:product.version+1});
  edit.set(ref(manager,'productPrivate',id),{supplier:'Second supplier'});
  edit.set(ref(manager,'activity','manager-edit-event'),{actor:managerId,kind:'Item edited',label:'Renamed by manager',store:'branch',change:0,createdAt:serverTimestamp()});
  await edit.commit();
  assert.equal((await data('products',id)).name,'Renamed by manager');
  assert.equal((await data('products',id)).barcode,'MGR-002');
  assert.equal(await data('barcodes','mgr-001'),undefined);
  assert.equal((await data('barcodes','mgr-002')).product,id);
  assert.equal((await data('productPrivate',id)).supplier,'Second supplier');
  const renamed=await data('products',id);
  const duplicate=writeBatch(manager);
  duplicate.update(ref(manager,'products',id),{name:'Duplicate barcode',barcode:'GiftBook',version:renamed.version+1});
  await assertFails(duplicate.commit());
  const noRemove=writeBatch(manager);
  noRemove.update(ref(manager,'products',id),{name:'Missing old barcode cleanup',barcode:'',version:renamed.version+1});
  await assertFails(noRemove.commit());
  const clear=writeBatch(manager);
  clear.delete(ref(manager,'barcodes','mgr-002'));
  clear.update(ref(manager,'products',id),{barcode:'',version:renamed.version+1});
  await clear.commit();
  assert.equal((await data('products',id)).barcode,'');
  assert.equal(await data('barcodes','mgr-002'),undefined);
  const stock={id,...(await getDoc(stockDoc(manager,tenant,'branch',id))).data()};
  await countStock(manager,tenant,managerId,stock,4,'Manager recount','manager-count','branch');
  assert.equal((await getDoc(stockDoc(manager,tenant,'branch',id))).data().quantity,4);
  await assertFails(updateDoc(ref(second,'products',id),{name:'Cashier edit',version:renamed.version+2}));
  await assertFails(setDoc(ref(manager,'members',managerId),{role:'owner',active:true,register:'M1'}));
  await assertFails(setDoc(ref(manager,'stores','manager-store'),{name:'Not allowed'}));
  await assertFails(updateDoc(doc(manager,'businesses',tenant),{name:'Not allowed'}));
});

test('the largest card sale at a branch store stays within the rules limit',async()=>{
  const bid='card-branch';
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'businesses',bid),{currency:'TND',advanced:true});
    await setDoc(ref(db,'stores','shop2',bid),{name:'Shop 2'});
    await setDoc(ref(db,'members','cashier',bid),{active:true,role:'cashier',job:'cashier',store:'shop2',register:'02',tasks:['sales','customers','quotes']});
    for(let i=0;i<5;i++){
      await setDoc(ref(db,'products','p'+i,bid),{name:'p'+i,price:1000,vatRateBps:1900,version:1,active:true});
      await setDoc(stockDoc(db,bid,'shop2','p'+i),{quantity:3,threshold:2,version:1,costRef:'p'+i});
    }
  });
  const customer=await saveCustomer(cashier,bid,'shop2','Branch Customer',undefined,undefined,'cashier');
  const lines=[0,1,2,3,4].map(i=>({product:'p'+i,quantity:2,price:1000,version:1,itemDiscount:100}));
  const basket={id:'heavy',lines,basketDiscount:500,channel:'card',cash:4000,customer:customer.name,customerId:customer.id,customerPhone:'12345678'};
  const sale=await sellBasket(cashier,bid,'cashier','02','shop2','TND',basket,'cash',9000);
  assert.deepEqual([sale.total,sale.cash,sale.low],[9000,4000,true]);
  for(const i of [0,1,2,3,4])await env.withSecurityRulesDisabled(context=>updateDoc(stockDoc(context.firestore(),bid,'shop2','p'+i),{quantity:3}));
  const quote=await saveQuote(cashier,bid,'cashier','shop2','TND',{...basket,id:'heavy-quote'},0);
  assert.equal((await convertQuote(cashier,bid,'cashier','02',quote,9000,'card')).channel,'card');
});

test('card payments cover all or part of a sale and store the cash part once',async()=>{
  for(const advanced of [true,false]){
    const bid='card-'+advanced;
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      await setDoc(doc(db,'businesses',bid),{currency:'TND',advanced});
      await setDoc(ref(db,'members','owner',bid),{active:true,role:'owner',register:'01'});
      await setDoc(ref(db,'members','cashier',bid),{active:true,role:'cashier',register:'02'});
      for(let i=0;i<5;i++){
        await setDoc(ref(db,'products','p'+i,bid),{name:'p'+i,price:1000,vatRateBps:1900,version:1,active:true});
        await setDoc(ref(db,'stocks','p'+i,bid),{quantity:50,threshold:0,version:1,costRef:'p'+i});
      }
    });
    const lines=[0,1,2,3,4].map(i=>({product:'p'+i,quantity:2,price:1000,version:1,itemDiscount:100}));
    const total=9500-500;
    const customer=advanced?await saveCustomer(cashier,bid,'main','Card Customer',undefined,undefined,'cashier'):undefined;
    const basket={lines,basketDiscount:500,channel:'card',...(customer?{customer:customer.name,customerId:customer.id}:{})};
    const pay=(id,extra={},method='cash',received=total)=>sellBasket(cashier,bid,'cashier','02','main','TND',{...basket,id,...extra},method,received);
    const stored=async(group,id)=>(await getDoc(ref(owner,group,id,bid))).data();
    const full=await pay('card-full');
    assert.equal(full.channel,'card');
    assert.equal((await stored('payments','card-full')).method,'card');
    const mixed=await pay('card-mixed',{cash:4000});
    assert.equal(mixed.cash,4000);
    assert.equal(mixed.total,total);
    const payment=await stored('payments','card-mixed');
    assert.deepEqual([payment.amount,payment.cash,payment.method],[total,4000,'card']);
    assert.equal((await pay('card-mixed',{cash:4000})).id,'card-mixed');
    assert.equal((await stored('stocks','p0')).quantity,46);
    await assert.rejects(pay('card-mixed',{cash:3000}),/different checkout/);
    await assert.rejects(pay('card-over',{cash:total}),/cash received/);
    // A tampered client cannot make the sale and its payment disagree.
    const {id,...sale}=mixed;
    const write=(key,paidCash)=>{
      const batch=writeBatch(cashier);
      batch.set(ref(cashier,'sales',key,bid),{...sale,lines:[sale.lines[0]],total:sale.lines[0].quantity*1000-sale.lines[0].discount,received:sale.lines[0].quantity*1000-sale.lines[0].discount,cash:500,createdAt:serverTimestamp()});
      batch.set(ref(cashier,'payments',key,bid),{actor:'cashier',amount:sale.lines[0].quantity*1000-sale.lines[0].discount,method:'card',cash:paidCash,approval:'',createdAt:serverTimestamp()});
      batch.update(ref(cashier,'stocks','p0',bid),{quantity:44,version:4,kind:'basket',ref:key,line:0,updatedAt:serverTimestamp()});
      return batch.commit();
    };
    await assertFails(write('card-forged',900));
    await write('card-honest',500);
    const transfer=()=>pay('transfer-'+advanced,{channel:'transfer',customer:undefined,customerId:undefined});
    if(advanced)assert.equal((await transfer()).channel,'transfer');
    else await assertFails(transfer());
  }
});

test('a reference belongs to one item and the next code follows the latest item',async()=>{
  const entry=(reference,barcode)=>stockEntry([reference,'Item '+reference,'','','1','1','0','1','0',barcode],3);
  const add=(reference,barcode,key)=>addStockEntry(owner,tenant,'owner','main',entry(reference,barcode),key);
  assert.equal(await add('A/09','900','REFA'),true);
  assert.equal(await add('A/09','900','REFA'),false);
  await assert.rejects(add('a/09','901','REFB'),/reference already belongs/);
  assert.equal(await add('A/10','901','REFB'),true);
  const a=ref(owner,'products','sku_REFA'),key=name=>ref(owner,'references',name);
  // Without the matching reference document, neither a new item nor a changed reference is accepted.
  await assertFails(setDoc(ref(owner,'products','sku_REFC'),{name:'C',sku:'REFC',reference:'A/11',barcode:'',category:'',unit:'each',price:1,active:true,version:1,createdAt:serverTimestamp()}));
  await assertFails(updateDoc(a,{reference:'A/10',version:2}));
  await assertFails(updateDoc(a,{reference:'',version:2}));
  await assertFails(deleteDoc(key('a|09')));
  await assertFails(setDoc(key('a|12'),{product:'sku_REFA'}));
  await assertFails(updateDoc(a,{createdAt:serverTimestamp(),version:2}));
  const stale=writeBatch(owner);
  stale.set(key('a|12'),{product:'sku_REFA'});stale.update(a,{reference:'A/12',version:2});
  await assertFails(stale.commit());
  const move=writeBatch(owner);
  move.set(key('a|12'),{product:'sku_REFA'});move.delete(key('a|09'));move.update(a,{reference:'A/12',version:2});
  await move.commit();
  await updateDoc(a,{price:2000,version:3});
  const item=(reference,barcode,at)=>({id:reference,reference,barcode,createdAt:at&&{toMillis:()=>at}});
  assert.equal(nextCode([],'reference'),'1001');
  assert.equal(nextCode([item('REF-009','5',2),item('REF-900','6',1)],'reference'),'REF-010');
  assert.equal(nextCode([item('8',''),item('10','0099'),item('9','')],'reference'),'11');
  assert.equal(nextCode([item('8',''),item('10','0099'),item('9','')],'barcode'),'0100');
  assert.equal(nextCode([item('1','7',5),item('2','6',1)],'reference'),'3');
  assert.equal(nextCode([item('MUG','',1)],'reference'),'MUG-1');
});

test('a stock reset removes every item in all stores, keeps sales and costs, and lets the same file be imported again',async()=>{
  const bid='reset';
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'businesses',bid),{currency:'TND'});
    await setDoc(ref(db,'stores','branch',bid),{name:'Branch'});
    await setDoc(ref(db,'members','owner',bid),{active:true,role:'owner',register:'01'});
    await setDoc(ref(db,'members','cashier',bid),{active:true,role:'cashier',job:'manager',store:'main',register:'02',tasks:['sales']});
    await setDoc(ref(db,'products','legacy',bid),{name:'Legacy',price:1000,version:1,active:true,barcode:''});
    await setDoc(ref(db,'barcodes','orphan',bid),{product:'gone'});
  });
  const entry=i=>stockEntry(['R'+i,'Item '+i,'','Supplier','2','1','19','5','0','B'+i],3);
  for(let i=0;i<45;i++)await addStockEntry(owner,bid,'owner',i%3?'main':'branch',entry(i),'row'+i);
  const id='sku_ROW1',before=(await getDoc(ref(owner,'products',id,bid))).data();
  const sale=await sellBasket(owner,bid,'owner','01','main','TND',{id:'kept',lines:[{product:id,quantity:1,price:before.price,version:1}]},'cash',2000);
  // One item cannot lose only part of itself, and a manager cannot delete anything.
  await assertFails(deleteDoc(ref(owner,'references','r1',bid)));
  await assertFails(deleteDoc(ref(owner,'barcodes','b1',bid)));
  await assertFails(deleteDoc(stockDoc(owner,bid,'main',id)));
  await assertFails(deleteDoc(stockDoc(owner,bid,'branch','sku_ROW0')));
  await assertFails(deleteDoc(ref(owner,'productPrivate',id,bid)));
  await assertFails(deleteDoc(ref(cashier,'products',id,bid)));
  const snapshot=await stockSnapshot(owner,bid,['main','branch']);
  assert.equal(snapshot.products.length,46);
  await assertFails(resetStock(cashier,bid,'cashier',{...snapshot,owned:new Map([...snapshot.owned].map(([key,refs])=>[key,refs.map(row=>doc(cashier,row.path))]))}));
  await resetStock(owner,bid,'owner',snapshot);
  const after=await stockSnapshot(owner,bid,['main','branch']);
  assert.equal(after.owned.size,0);
  assert.deepEqual((await getDoc(ref(owner,'deletedItems',id,bid))).data(),{name:'Item 1',reference:'R1'});
  await assertFails(setDoc(ref(cashier,'deletedItems',id,bid),{name:'Forged',reference:''}));
  assert.equal((await getDoc(ref(owner,'sales','kept',bid))).data().total,2000);
  assert.deepEqual(await reportProfit(owner,bid,[sale]),{amount:2000-1000-sale.lines[0].vatAmount,missingReceipts:0});
  assert.equal(await addStockEntry(owner,bid,'owner','main',entry(1),'row1'),true);
});

test('workers add their own punches, nobody edits them, and hours leave out breaks',async()=>{
  const bid='hours',own=(db,id='p1')=>doc(db,'businesses',bid,'members','cashier','clock',id);
  await assert.rejects(punch(cashier,tenant,'cashier','main','in'),/PERMISSION_DENIED/,'a disabled worker cannot clock in');
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'businesses',bid),{currency:'TND'});
    await setDoc(ref(db,'members','owner',bid),{active:true,role:'owner',register:'01'});
    await setDoc(ref(db,'members','cashier',bid),{active:true,role:'cashier',register:'02'});
  });
  await punch(cashier,bid,'cashier','main','in');
  await assertFails(setDoc(own(owner),{kind:'in',store:'main',createdAt:serverTimestamp()}));
  await assertFails(setDoc(own(cashier),{kind:'in',store:'main',createdAt:Timestamp.fromMillis(1)}));
  await assertFails(setDoc(own(cashier),{kind:'late',store:'main',createdAt:serverTimestamp()}));
  await setDoc(own(cashier),{kind:'out',store:'main',createdAt:serverTimestamp()});
  await assertFails(updateDoc(own(cashier),{kind:'in'}));
  await assertFails(deleteDoc(own(cashier)));
  await assertFails(deleteDoc(own(owner)));
  assert.equal((await getDoc(own(owner))).data().kind,'out');
  const h=3600000,day=[['in',8],['break',12],['back',12.5],['out',17]].map(([kind,at])=>({kind,at:at*h}));
  const {spans,state}=readClock(day,20*h);
  assert.equal(state,'off');
  assert.deepEqual(clockTotals(spans,0,24*h),{work:8.5*h,rest:.5*h,breaks:1});
  assert.equal(clockTotals(spans,10*h,24*h).work,6.5*h);
  assert.equal(hoursLabel(8.5*h),'8 h 30');
  assert.equal(readClock(day.slice(0,2),13*h).state,'break');
  const forgot=readClock([{kind:'in',at:0},{kind:'in',at:30*h}],31*h);
  assert.deepEqual([forgot.state,forgot.missed,clockTotals(forgot.spans,0,99*h).work],['working',true,h]);
});

test('the owner chooses the sales screen and turns credit off',async()=>{
  const shop=db=>doc(db,'businesses',tenant);
  await updateDoc(shop(owner),{salesView:'compact',credit:false});
  await assertFails(updateDoc(shop(owner),{salesView:'huge'}));
  await assertFails(updateDoc(shop(owner),{credit:'no'}));
  await assertFails(updateDoc(shop(cashier),{salesView:'photo'}));
});

test('sales made offline keep their time and price, may take stock below zero, and sync once',async()=>{
  const bid='offline';
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'businesses',bid),{currency:'TND',advanced:true});
    await setDoc(ref(db,'stores','shop2',bid),{name:'Shop 2'});
    await setDoc(ref(db,'members','cashier',bid),{active:true,role:'cashier',store:'shop2',register:'02'});
    for(let i=0;i<5;i++){
      await setDoc(ref(db,'products','p'+i,bid),{name:'p'+i,price:1500,vatRateBps:1900,version:2,active:i!==1});
      await setDoc(stockDoc(db,bid,'shop2','p'+i),{quantity:1,threshold:2,version:1,costRef:'p'+i});
    }
  });
  const customer=await saveCustomer(cashier,bid,'shop2','Late Customer',undefined,undefined,'cashier');
  const lines=[0,1,2,3,4].map(i=>({product:'p'+i,quantity:3,price:1000,version:1,itemDiscount:100}));
  const basket={id:'late',lines,basketDiscount:500,channel:'card',cash:4000,customer:customer.name,customerId:customer.id,customerPhone:'12345678'};
  const total=14000,at=new Date(Date.now()-6*3600_000);
  const sell=(id,when,extra={},method='cash',received=total)=>sellBasket(cashier,bid,'cashier','02','shop2','TND',{...basket,id,...extra},method,received,when);
  await assert.rejects(sell('late'),/Price or product changed/);
  const sale=await sell('late',at);
  assert.equal(sale.createdAt.toMillis(),at.getTime());
  assert.ok(sale.syncedAt.toMillis()>at.getTime());
  assert.equal((await sell('late',at)).id,'late');
  const payment=(await getDoc(ref(cashier,'payments','late',bid))).data();
  assert.deepEqual([payment.amount,payment.createdAt.toMillis()],[total,at.getTime()]);
  await sell('late-deposit',at,{channel:undefined,cash:undefined},'deposit',1000);
  await env.withSecurityRulesDisabled(async context=>assert.equal((await getDoc(stockDoc(context.firestore(),bid,'shop2','p0'))).data().quantity,-5));
  await assertFails(sell('late-old',new Date(Date.now()-90*86400_000)));
  await assertFails(sell('late-future',new Date(Date.now()+3*86400_000)));
  await assertFails(sell('late-version',at,{lines:lines.map(line=>({...line,version:9}))}));
});
