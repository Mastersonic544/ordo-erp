import {runTransaction,type Firestore} from 'firebase/firestore';
import {activity} from './activity.ts';
import {parseMoney,stockDoc,storeDoc} from './model.ts';
import {parseVatRate} from './vat.ts';

export const stockHeaders=['name','category','supplier','selling_price_ttc','purchase_price','vat_percent','quantity','low_stock_threshold','barcode','reference'] as const;
export const materialHeaders=['name','supplier','unit','custom_unit','purchase_price','quantity'] as const;
export const materialUnits={each:'Pieces',roll:'Rolls',kg:'kg',g:'g',l:'L',ml:'mL',m:'m',box:'Boxes',bag:'Bags',custom:'Custom unit'} as const;
export type MaterialUnit=keyof typeof materialUnits;
export const decimalUnit=(unit:MaterialUnit)=>['kg','l','m','custom'].includes(unit);
type StockEntry={barcode?:string;image?:string;reference?:string;name:string;category:string;supplier:string;price:number;unitCost:number;vatRateBps:number;quantity:number;threshold:number};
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
  const [name,category,supplier,selling,purchase,vat,count,threshold,barcode='',reference='']=cells.map((v,i)=>/^null$/i.test(v)?'':i>=8?v.replace(/^="(\d+)"$/,'$1'):v);
  if(barcode&&!/^[A-Za-z0-9_-]{1,80}$/.test(barcode))throw Error('Invalid barcode');
  return {...(barcode?{barcode}:{}),name:field(name,'name',120),category:field(category,'category',80),supplier:field(supplier,'supplier',120),
    price:selling?price(selling,'selling_price_ttc',exponent,1):0,unitCost:price(purchase||'0','purchase_price',exponent),
    vatRateBps:parseVatRate(vat||'0'),...(reference?{reference:field(reference,'reference',120)}:{}),quantity:whole(count||'0','quantity',1_000_000),threshold:whole(threshold||'0','low_stock_threshold',1_000_000)};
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

export function addStockEntry(db:Firestore,bid:string,actor:string,store:string,entry:StockEntry,key=crypto.randomUUID() as string){
  const sku=key.toUpperCase(),id='sku_'+sku;
  const product=storeDoc(db,bid,'products',id);
  const {name,category,supplier,price,unitCost,vatRateBps,quantity,threshold}=entry;
  const reference=entry.reference?.trim()??'';
  return runTransaction(db,async tx=>{
    if((await tx.get(product)).exists())return false;
    const barcode=entry.barcode??'';
    if(barcode){
      const code=storeDoc(db,bid,'barcodes',barcode.toLowerCase());
      if((await tx.get(code)).exists())throw Error('This barcode already belongs to another item.');
      tx.set(code,{product:id});
    }
    tx.set(product,{name,sku,reference,barcode,category,unit:'each',price,vatRateBps,active:Boolean(name&&price),version:1,image:entry.image??''});
    if(supplier)tx.set(storeDoc(db,bid,'productPrivate',id),{supplier});
    tx.set(storeDoc(db,bid,'stockCosts',key),{store,product:id,unitCost});
    tx.set(stockDoc(db,bid,store,id),{quantity,threshold,version:1,costRef:key});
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
