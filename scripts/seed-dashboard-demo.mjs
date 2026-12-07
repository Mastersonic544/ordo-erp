import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
const project = 'demo-ordo';
const database = 'projects/' + project + '/databases/(default)';
const endpoint = 'http://127.0.0.1:' + config.emulators.firestore.port + '/v1/' + database + '/documents';
const workspace = 'businesses/atlas';
const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const prefix = 'showcase-';

async function call(path, body) {
  const response = await fetch(endpoint + path, {method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
  if(!response.ok)throw Error('Demo Firestore ' + path + ' returned ' + response.status + ': ' + (await response.text()).slice(0,400));
  return response.json();
}
function value(input) {
  if(input instanceof Date)return {timestampValue:input.toISOString()};
  if(Array.isArray(input))return {arrayValue:{values:input.map(value)}};
  if(typeof input==='number')return {integerValue:String(input)};
  if(typeof input==='boolean')return {booleanValue:input};
  if(typeof input==='object')return {mapValue:{fields:fields(input)}};
  return {stringValue:input};
}
function fields(input) {
  return Object.fromEntries(Object.entries(input).map(([key,item])=>[key,value(item)]));
}
const docs = new Map();
function put(path,data) {
  const name=database+'/documents/'+workspace+'/'+path;
  docs.set(name,{update:{name,fields:fields(data)},currentDocument:{exists:false}});
}

const business=(await call('/'+workspace)).fields;
if(!business?.timezone?.stringValue || !business?.currency?.stringValue)throw Error('Seed the Atlas workspace first.');
const zone=business.timezone.stringValue;
const currency=business.currency.stringValue;
const minor=10**Number(business.exponent.integerValue);
const storeIds=['main',prefix+'market',prefix+'harbor'];
put('stores/'+storeIds[1],{name:'Market Store'});
put('stores/'+storeIds[2],{name:'Harbor Store'});
const collections = [
  ['Homeware',['Ceramic mug','Glass tumbler','Serving bowl','Tea towel','Woven coaster'],['Sand','Slate','Ivory','Olive'],12],
  ['Stationery',['Pocket notebook','Weekly planner','Greeting card pack','Pen set','Desk pad'],['Classic','Botanical','Geometric','Coastal'],7],
  ['Treats',['Chocolate bar','Butter biscuits','Fruit preserves','Loose-leaf tea','Roasted almonds'],['Original','Citrus','Spiced','Dark'],8],
  ['Accessories',['Canvas tote','Key ring','Travel pouch','Cotton scarf','Card holder'],['Navy','Rust','Stone','Moss'],15],
  ['Decor',['Soy candle','Mini vase','Picture frame','Decorative tray','Reed diffuser'],['Amber','Linen','Sea glass','Walnut'],18],
  ['Gift sets',['Tea gift set','Desk gift set','Weekend gift box','Kitchen gift set','Welcome hamper'],['Small','Classic','Signature','Deluxe'],26],
];

const products=collections.flatMap(([category,items,variants,basePrice],group)=>
  items.flatMap((name,item)=>variants.map((variant,index)=>{
    const sequence=1+group*20+item*4+index;
    const sku='DEMO-'+String(sequence).padStart(3,'0');
    return {id:'sku_'+sku,sku,name:name+' · '+variant,category,unit:'each',barcode:'DEMO'+String(sequence).padStart(5,'0'),
      price:Math.round((basePrice+item*2+index*3+0.5)*minor),active:true,version:1};
  })),
);
const stocks=new Map();
for(const [index,{id,...product}] of products.entries()){
  put('products/'+id,product);
  put('barcodes/'+product.barcode.toLowerCase(),{product:id});
  for(const [storeIndex,store] of storeIds.entries()){
    const costRef=prefix+String(index+1)+'-'+storeIndex;
    const unitCost=Math.round(product.price*(50+(index*7+storeIndex*3)%21)/100);
    put('stockCosts/'+costRef,{store,product:id,unitCost});
    stocks.set(store+'/'+id,{quantity:28+(index*13+storeIndex*7)%37,threshold:6,version:1,costRef});
  }
}

const dayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const clockFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
const now=new Date();
const today=dayFormatter.format(now);
const hours=[8,9,10,11,12,13,14,15,16,17,18,19,20];
const baseTraffic=[1,2,4,6,8,5,3,4,7,9,7,4,1];
let receipts=0, payments=0;
function localTime(day,hour,minute) {
  const desired=hour*60+minute;
  let candidate=new Date(day+'T12:00:00Z');
  for(let i=0;i<3;i++){
    const [h,m]=clockFormatter.format(candidate).split(':').map(Number);
    const offsetDays=Math.round((Date.parse(day+'T00:00:00Z')-Date.parse(dayFormatter.format(candidate)+'T00:00:00Z'))/86400000);
    if(offsetDays===0 && h*60+m===desired)return candidate;
    candidate=new Date(candidate.getTime()+(offsetDays*1440+desired-h*60-m)*60000);
  }
  throw Error('Could not place receipt in business time zone.');
}
for(let ago=6;ago>=0;ago--){
  const day=new Date(Date.parse(today+'T00:00:00Z')-ago*86400000).toISOString().slice(0,10);
  const dayKey=Number(day.replaceAll('-',''));
  for(const [hourIndex,hour] of hours.entries()){
    const slots=Math.max(1,baseTraffic[hourIndex]+((dayKey+hour)%4)-1);
    for(let slot=0;slot<slots;slot++){
      const minute=Math.floor((slot+0.5)*60/slots);
      const createdAt=localTime(day,hour,minute);
      if(createdAt>=now)continue;
      const rand=dayKey%7919+hour*211+slot*53;
      const store=storeIds[rand%10<5?0:rand%10<8?1:2];
      const method=rand%9===0?'unpaid':'cash';
      const lineCount=rand%7===0?3:rand%3===0?2:1;
      const lines=Array.from({length:lineCount},(_,position)=>{
        const index=(rand*11+position*37)%products.length;
        const product=products[index];
        const quantity=(rand+position)%13===0?3:(rand+position)%5===0?2:1;
        const stock=stocks.get(store+'/'+product.id);
        const before=stock.quantity;
        stock.quantity-=quantity;
        stock.version++;
        if(stock.quantity<0)throw Error('Increase demo opening inventory.');
        return {product:product.id,name:product.name,price:product.price,productVersion:1,
          quantity,costRef:stock.costRef,low:before>stock.threshold&&stock.quantity<=stock.threshold};
      });
      const total=lines.reduce((sum,line)=>sum+line.price*line.quantity,0);
      const saleId=prefix+day.replaceAll('-','')+'-'+hour+'-'+String(slot).padStart(2,'0');
      const {costRef, ...first}=lines[0];
      put('sales/'+saleId,{...first,low:lines.some(line=>line.low),lines,total,store,actor:'owner',register:'01',currency,
        method,received:method==='cash'?total:0,customer:method==='unpaid'?'Demo account':'',createdAt});
      receipts++;
      if(method==='cash'||rand%2===0){
        const paidAt=method==='cash'?createdAt:new Date(createdAt.getTime()+38*60_000);
        if(paidAt<now){
          put('payments/'+saleId,{actor:'owner',amount:total,method:'cash',approval:'',recordedBy:'owner',createdAt:paidAt});
          payments++;
        }
      }
    }
  }
}
for(const [key,stock] of stocks){
  const [store,product]=key.split('/');
  put(store==='main'?'stocks/'+product:'stores/'+store+'/stocks/'+product,stock);
}

// Emulator-only dry reads plus create preconditions keep existing fixture and user edits intact.
let added=0;
const entries=[...docs.values()];
for(let i=0;i<entries.length;i+=200){
  const batch=entries.slice(i,i+200);
  const state=await call(':batchGet',{documents:batch.map(write=>write.update.name),mask:{fieldPaths:['__name__']}});
  const existing=new Set(state.flatMap(result=>result.found?[result.found.name]:[]));
  const missing=batch.filter(write=>!existing.has(write.update.name));
  if(missing.length){
    await call(':commit',{writes:missing});
    added+=missing.length;
  }
}
console.log('Demo contains '+products.length+' sample products, '+stocks.size+' store stock records, '+receipts+' receipts and '+payments+' payments across seven business dates. Added '+added+' fixture documents.');

