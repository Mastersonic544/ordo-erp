import {collection,getDocsFromServer,runTransaction,serverTimestamp,writeBatch,type DocumentReference,type Firestore} from 'firebase/firestore';
import {activity} from './activity.ts';
import {parseMoney,productReference,referenceKey,stockDoc,storeDoc,type Product,type Stock} from './model.ts';
import {parseVatRate} from './vat.ts';

export const stockHeaders=['reference','name','category','supplier','selling_price_ttc','purchase_price','vat_percent','quantity','low_stock_threshold','barcode'] as const;
// Files saved before the reference became the first column.
export const oldStockHeaders=[...stockHeaders.slice(1),'reference'];
export const materialHeaders=['name','supplier','unit','custom_unit','purchase_price','quantity'] as const;
export const materialUnits={each:'Pieces',roll:'Rolls',kg:'kg',g:'g',l:'L',ml:'mL',m:'m',box:'Boxes',bag:'Bags',custom:'Custom unit'} as const;
export type MaterialUnit=keyof typeof materialUnits;
export const decimalUnit=(unit:MaterialUnit)=>['kg','l','m','custom'].includes(unit);
type StockEntry={reference:string;barcode?:string;image?:string;name:string;category:string;supplier:string;price:number;unitCost:number;vatRateBps:number;quantity:number;threshold:number};
type MaterialEntry={name:string;supplier:string;unit:MaterialUnit;customUnit:string;cost:number;quantity:number};
function field(value:string,label:string,limit:number,required=false){
  if((required&&!value)||value.length>limit)throw Error(label+': '+(value?'maximum '+limit+' characters.':'required.'));
  return value;
}
function whole(value:string,label:string,max:number){
  if(!/^\d+$/.test(value)||Number(value)>max)throw Error(label+': enter a whole number from 0 to '+max+'.');
  return Number(value);
}
function price(value:string,label:string,exponent:number,min=0){
  let amount;
  try{amount=parseMoney(value,exponent);}catch{throw Error(label+': enter a valid amount.');}
  if(amount<min||amount>100_000_000)throw Error(label+': amount outside the allowed range.');
  return amount;
}

export function stockEntry(cells:string[],exponent:number):StockEntry{
  const [reference,name,category,supplier,selling,purchase,vat,count,threshold,barcode='']=cells.map((v,i)=>/^null$/i.test(v)?'':i===0||i===9?v.replace(/^="(\d+)"$/,'$1'):v);
  if(barcode&&!/^[A-Za-z0-9_-]{1,80}$/.test(barcode))throw Error('Invalid barcode');
  return {reference:field(reference,'reference',120,true),...(barcode?{barcode}:{}),name:field(name,'name',120),category:field(category,'category',80),supplier:field(supplier,'supplier',120),
    price:selling?price(selling,'selling_price_ttc',exponent,1):0,unitCost:price(purchase||'0','purchase_price',exponent),
    vatRateBps:parseVatRate(vat||'0'),quantity:whole(count||'0','quantity',1_000_000),threshold:whole(threshold||'0','low_stock_threshold',1_000_000)};
}
export function materialEntry(cells:string[],exponent:number):MaterialEntry{
  const [name,supplier,code,custom,purchase,count]=cells;
  if(!Object.hasOwn(materialUnits,code))throw Error('unit: use '+Object.keys(materialUnits).join(', ')+'.');
  const unit=code as MaterialUnit;
  if(custom&&unit!=='custom')throw Error('custom_unit: leave this blank unless unit is custom.');
  const quantity=decimalUnit(unit)?priceQuantity(count):whole(count,'quantity',1_000_000_000);
  if(!quantity)throw Error('quantity: enter more than zero.');
  return {name:field(name,'name',100,true),supplier:field(supplier,'supplier',120),unit,
    customUnit:field(custom,'custom_unit',24,unit==='custom'),cost:price(purchase,'purchase_price',exponent),quantity};
}
function priceQuantity(value:string){
  let quantity;
  try{quantity=parseMoney(value,3);}catch{throw Error('quantity: enter a number with up to three decimal places.');}
  if(quantity>1_000_000_000)throw Error('quantity: amount outside the allowed range.');
  return quantity;
}

// The code after the latest item's, keeping its prefix and leading zeros. Items saved before dates were recorded count by highest code.
export function nextCode(products:Product[],kind:'reference'|'barcode'){
  const used=new Set(products.map(p=>(kind==='barcode'?p.barcode:productReference(p))?.toLowerCase()));
  const order=new Intl.Collator('en',{numeric:true});
  let latest:Product|undefined;
  for(const p of products){
    if(!p[kind]?.trim())continue;
    const newer=(p.createdAt?.toMillis()??0)-(latest?.createdAt?.toMillis()??0);
    if(!latest||newer>0||(newer===0&&order.compare(p[kind]!,latest[kind]!)>0))latest=p;
  }
  let code=latest?.[kind]?.trim()??'1000';
  do{
    const digits=/\d+$/.exec(code)?.[0];
    code=digits?code.slice(0,-digits.length)+String(BigInt(digits)+1n).padStart(digits.length,'0'):code+'-1';
  }while(used.has(code.toLowerCase()));
  return code;
}

export function addStockEntry(db:Firestore,bid:string,actor:string,store:string,entry:StockEntry,key=crypto.randomUUID() as string){
  const sku=key.toUpperCase(),id='sku_'+sku;
  const product=storeDoc(db,bid,'products',id);
  const {name,category,supplier,price,unitCost,vatRateBps,quantity,threshold}=entry;
  const reference=entry.reference.trim(),owned=storeDoc(db,bid,'references',referenceKey(reference));
  return runTransaction(db,async tx=>{
    if((await tx.get(product)).exists())return false;
    if((await tx.get(owned)).exists())throw Error('This reference already belongs to another item.');
    const barcode=entry.barcode??'';
    if(barcode){
      const code=storeDoc(db,bid,'barcodes',barcode.toLowerCase());
      if((await tx.get(code)).exists())throw Error('This barcode already belongs to another item.');
      tx.set(code,{product:id});
    }
    tx.set(owned,{product:id});
    tx.set(product,{name,sku,reference,barcode,category,unit:'each',price,vatRateBps,active:Boolean(name&&price),version:1,image:entry.image??'',createdAt:serverTimestamp()});
    if(supplier)tx.set(storeDoc(db,bid,'productPrivate',id),{supplier});
    // Past sales keep their cost after a reset, so an item imported again needs a new one.
    const cost=crypto.randomUUID();
    tx.set(storeDoc(db,bid,'stockCosts',cost),{store,product:id,unitCost});
    tx.set(stockDoc(db,bid,store,id),{quantity,threshold,version:1,costRef:cost});
    tx.set(...activity(db,bid,actor,'Item added',name||barcode||sku,store,quantity));
    return true;
  });
}

export function addMaterialEntry(db:Firestore,bid:string,actor:string,store:string,entry:MaterialEntry,key=crypto.randomUUID() as string){
  const ref=storeDoc(db,bid,'rawMaterials',key);
  return runTransaction(db,async tx=>{
    if((await tx.get(ref)).exists())return false;
    const {name,unit,customUnit,supplier,cost,quantity}=entry;
    const event=activity(db,bid,actor,'Material received',name,store,quantity);
    tx.set(...event);
    tx.set(ref,{name,store,unit,...(unit==='custom'?{customUnit}:{}),supplier,cost,quantity,event:event[0].id});
    return true;
  });
}

// Read from the server, so a reset never misses an item another device just added.
export async function stockSnapshot(db:Firestore,bid:string,stores:string[]){
  const all=(...path:string[])=>getDocsFromServer(collection(db,'businesses',bid,...path));
  const [products,details,references,barcodes,...counts]=await Promise.all([all('products'),all('productPrivate'),all('references'),all('barcodes'),
    ...stores.map(store=>store==='main'?all('stocks'):all('stores',store,'stocks'))]);
  const owned=new Map<string,DocumentReference[]>();
  const own=(product:string,ref:DocumentReference)=>owned.set(product,[...owned.get(product)??[],ref]);
  for(const row of [products,details,...counts].flatMap(found=>found.docs))own(row.id,row.ref);
  for(const row of [...references.docs,...barcodes.docs])own(row.data().product,row.ref);
  return {owned,products:products.docs.map(row=>({id:row.id,...row.data()} as Product)),
    suppliers:new Map(details.docs.map(row=>[row.id,row.data().supplier as string])),
    stocks:new Map(stores.map((store,i)=>[store,counts[i].docs.map(row=>({id:row.id,...row.data()} as Stock))]))};
}
// Each item goes with everything that points to it, so an interrupted reset leaves whole items and can be run again.
export async function resetStock(db:Firestore,bid:string,actor:string,{owned,products}:Pick<Awaited<ReturnType<typeof stockSnapshot>>,'owned'|'products'>,progress:(done:number,total:number)=>void=()=>{}){
  const groups=[...owned],items=new Map(products.map(product=>[product.id,product]));
  // The rules look up each item once per batch and allow 20 lookups; more stores mean more documents per item.
  const size=Math.max(1,Math.min(8,Math.floor(40/Math.max(1,...groups.map(([,refs])=>refs.length+1))))),parallel=5;
  for(let i=0;i<groups.length;i+=size*parallel){
    progress(i,groups.length);
    await Promise.all(Array.from({length:parallel},(_,n)=>groups.slice(i+n*size,i+(n+1)*size)).filter(part=>part.length).map(part=>{
      const batch=writeBatch(db);
      for(const [id,refs] of part){
        for(const ref of refs)batch.delete(ref);
        // History still names the item in old stock adjustments.
        const item=items.get(id);
        if(item)batch.set(storeDoc(db,bid,'deletedItems',id),{name:item.name,reference:productReference(item)});
      }
      return batch.commit();
    }));
  }
  const batch=writeBatch(db);
  batch.set(...activity(db,bid,actor,'Stock reset','',undefined,-products.length));
  await batch.commit();
}
