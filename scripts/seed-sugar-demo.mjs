import {readFileSync} from 'node:fs';

const remote=process.argv.includes('--hosted');
const project=remote?'ordo-workspace-demo':'demo-ordo';
const token=remote?process.env.ORDO_DEMO_ACCESS_TOKEN:'owner';
if(!token)throw Error('An authorized demo-project access token is required.');
const config=JSON.parse(readFileSync(new URL('../firebase.json',import.meta.url),'utf8'));
const origin=remote?'https://firestore.googleapis.com':'http://127.0.0.1:'+config.emulators.firestore.port;
const database='projects/'+project+'/databases/(default)';
const api=origin+'/v1/'+database;
const workspace=database+'/documents/businesses/atlas';
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
const store='sugar-demo';
const sku='SUGAR_DEMO_4G';
const product='sku_'+sku;
const actor='sugar-demo-fixture';
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Tunis'}).format(new Date());
const noon=Date.parse(date+'T11:00:00Z');
const records=new Map();
const put=(path,value)=>records.set(workspace+'/'+path,value);
const sugar={id:'sugar-demo-white',name:'White sugar',unit:'kg',cost:2800};
const paper={id:'sugar-demo-paper',name:'Printed wrapper',unit:'m',cost:650};
const samples=[
  {sugar:900,paper:1200,note:'Routine warm-up.'},
  {sugar:1250,paper:850,note:'Changeover between label designs.'},
  {sugar:850,paper:1100,note:'Routine run.'},
  {sugar:18400,paper:15500,note:'Heat sealer stopped mid-run. Check maintenance ticket DEMO-21.'},
  {sugar:1700,paper:1400,note:'Normal restart losses.'},
  {sugar:1120,paper:750,note:'Routine run.'},
  {sugar:31000,paper:3900,note:'Exceptional recorded sugar waste. Reconcile the weigh sheet and material issue log.'},
  {sugar:1350,paper:950,note:'Routine run.'},
];
let stock=0,stockValue=0,lastCost='';
for(const [index,sample] of samples.entries()){
  const id='sugar-'+String(index+1).padStart(3,'0');
  const when=new Date(noon-(samples.length-index-1)*86400000);
  const inputs=[{...sugar,used:100000,scrap:sample.sugar},{...paper,used:75000,scrap:sample.paper}];
  const output=Math.floor((inputs[0].used-inputs[0].scrap)/4);
  const usedCost=inputs.reduce((total,line)=>total+Math.round(line.used*line.cost/1000),0);
  const unitCost=Math.round((stockValue+usedCost)/(stock+output));
  put('productionRuns/'+id,{actor,store,product,inputs,output:'Sugar packets · 4 g (demo)',quantity:output,note:sample.note,createdAt:when});
  put('stockCosts/'+id,{product,store,unitCost});
  put('activity/'+id,{actor,kind:'Production completed',label:'Sugar packets · 4 g (demo)',store,change:output,createdAt:when});
  if(stock)put('stockCounts/'+id,{actor,store,product,quantity:stock+output,prior:stock,version:index,reason:'Demo production '+id,low:false,createdAt:when});
  stock+=output;
  stockValue=stock*unitCost;
  lastCost=id;
}
put('stores/'+store,{name:'Sugar Packaging (demo)'});
put('products/'+product,{name:'Sugar packets · 4 g (demo)',sku,barcode:'',category:'Sugar packaging demo',unit:'each',price:30,vatRateBps:1900,active:true,version:1});
put('stores/'+store+'/stocks/'+product,{quantity:stock,threshold:1000,version:samples.length,costRef:lastCost});
put('rawMaterials/'+sugar.id,{name:sugar.name,unit:sugar.unit,cost:sugar.cost,quantity:500000,store,supplier:'Demo Sugar Refinery',event:lastCost});
put('rawMaterials/'+paper.id,{name:paper.name,unit:paper.unit,cost:paper.cost,quantity:300000,store,supplier:'Demo Wrapper Printing',event:lastCost});
put('rawMaterials/sugar-demo-spool',{name:'Sealer film',unit:'custom',customUnit:'spool',cost:24500,quantity:12500,store,supplier:'Demo Wrapper Printing',event:lastCost});
for(const [id,name,email] of [['sugar-demo-refinery','Demo Sugar Refinery','refinery@example.test'],['sugar-demo-wrappers','Demo Wrapper Printing','wrappers@example.test']]){
  put('suppliers/'+id,{name,email,phone:'',address:'',notes:'Synthetic demonstration supplier',active:true,updatedAt:new Date(noon)});
}
function encode(value){
  if(value instanceof Date)return {timestampValue:value.toISOString()};
  if(Array.isArray(value))return {arrayValue:{values:value.map(encode)}};
  if(typeof value==='number')return {integerValue:String(value)};
  if(typeof value==='boolean')return {booleanValue:value};
  if(typeof value==='object')return {mapValue:{fields:fields(value)}};
  return {stringValue:value};
}
const fields=value=>Object.fromEntries(Object.entries(value).map(([key,item])=>[key,encode(item)]));
const marker=await fetch(origin+'/v1/'+workspace+'/stores/'+store,{headers});
if(marker.ok){console.log('Sugar demo already exists. No records changed.');process.exit(0);}
if(marker.status!==404)throw Error('Could not check demo store: HTTP '+marker.status);
const response=await fetch(api+'/documents:commit',{method:'POST',headers,body:JSON.stringify({
  writes:[...records].map(([name,record])=>({update:{name,fields:fields(record)},currentDocument:{exists:false}})),
})});
if(!response.ok)throw Error('Sugar demo was not written: HTTP '+response.status);
console.log('Created '+samples.length+' synthetic runs in Sugar Packaging (demo).');
