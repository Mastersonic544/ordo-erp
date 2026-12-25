// Adds invented customers, quotes, deliveries, suppliers, working hours and production to the Atlas demo, for the pictures in the guides.
const root='http://127.0.0.1:18080/v1/projects/demo-ordo/databases/(default)/documents/businesses/atlas';
const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
const value=input=>input instanceof Date?{timestampValue:input.toISOString()}:Array.isArray(input)?{arrayValue:{values:input.map(value)}}:typeof input==='number'?{integerValue:String(input)}:
  typeof input==='boolean'?{booleanValue:input}:typeof input==='object'?{mapValue:{fields:fields(input)}}:{stringValue:input};
const fields=input=>Object.fromEntries(Object.entries(input).map(([key,item])=>[key,value(item)]));
async function put(path,data,merge=false){
  const mask=merge?'?'+Object.keys(data).map(key=>'updateMask.fieldPaths='+key).join('&'):'';
  const reply=await fetch(root+(path&&'/'+path)+mask,{method:'PATCH',headers,body:JSON.stringify({fields:fields(data)})});
  if(!reply.ok)throw Error(path+' '+await reply.text());
}
const list=async group=>((await (await fetch(root+'/'+group+'?pageSize=300',{headers})).json()).documents??[]).map(row=>({id:row.name.split('/').pop(),...row.fields}));
const hour=3600_000,day=24*hour,now=Date.now();
await put('',{advanced:true,manufacturing:true,salesView:'detailed'},true);
const products=(await list('products')).filter(row=>row.id.startsWith('showcase')||row.name.stringValue.includes('·'));
const suppliers=['Sahel Trading','Maison Jasmin','Carthage Paper','Olive Coast'];
for(const [i,name] of suppliers.entries())await put('suppliers/docs-'+i,{name,email:'contact@'+name.toLowerCase().replaceAll(' ','-')+'.example',phone:'+216 00 000 00'+i,address:'Sfax',notes:'',active:true,updatedAt:new Date(now-i*day)});
await Promise.all(products.map((row,i)=>put('productPrivate/'+row.id,{supplier:suppliers[i%4]})));
const customers=['Café du Port','Amira Ben Salah','Hôtel Les Palmiers','Youssef Trabelsi','Librairie El Medina','Nour Gharbi'];
const line=(row,quantity)=>({product:row.id,name:row.name.stringValue,quantity,price:Number(row.price.integerValue),productVersion:1});
for(const [i,name] of customers.entries()){
  const id='docs-customer-'+i,items=[line(products[i*3],2+i%3),line(products[i*3+7],1+i%2)];
  await put('customers/'+id,{name,store:'main'});
  await put('customerDetails/'+id,{phone:'+216 00 000 01'+i,address:'Sfax',notes:''});
  await put('customerNameKeys/'+encodeURIComponent(name.toLowerCase()),{customer:id,store:'main'});
  const total=items.reduce((sum,item)=>sum+item.price*item.quantity,0),deposit=i%3?0:Math.round(total/3000)*1000,made=new Date(now-i*9*hour);
  await put('quotes/docs-quote-'+i,{actor:'owner',store:'main',customerId:id,customer:name,customerPhone:'',currency:'TND',lines:items,total,proposedDeposit:deposit,createdAt:made});
  const paid=i%2?total:Math.round(total/2000)*1000,{productVersion,...first}=items[0];
  await put('sales/docs-sale-'+i,{...first,productVersion,low:false,lines:items.map(item=>({...item,low:false})),total,actor:'owner',register:'01',store:'main',currency:'TND',method:paid===total?'cash':'deposit',received:paid,
    customer:name,customerId:id,customerPhone:'',createdAt:new Date(now-i*day-2*hour)});
  await put('payments/docs-sale-'+i,{actor:'owner',amount:paid,method:i%3===1?'card':'cash',approval:'',createdAt:new Date(now-i*day-2*hour)});
}
for(const [uid,name,job] of [['cashier','Sami','cashier'],['cashier2','Lina','cashier'],['courier','Walid','delivery']]){
  await put('members/'+uid,{active:true,role:'cashier',register:uid==='cashier'?'01':uid==='cashier2'?'02':'D1',store:'main',name,job,email:uid+'@ordo.test',tasks:job==='delivery'?['delivery']:['sales','customers','quotes']});
  for(let back=0;back<6;back++){
    const start=now-back*day-(uid==='cashier'?7.5:6)*hour;
    const punches=back?[['in',0],['break',3],['back',3.5],['out',7+back%2]]:[['in',0],['break',3],['back',3.6]];
    for(const [kind,at] of punches)await put(`members/${uid}/clock/docs-${back}-${kind}`,{kind,store:'main',createdAt:new Date(start+at*hour)});
  }
}
const date=at=>new Date(at).toISOString().slice(0,10);
for(const [i,status] of ['pending','out','pending','delivered','delivered'].entries())await put('deliveries/docs-'+i,{store:'main',assignee:'courier',assigneeName:'Walid',customer:customers[i],phone:'+216 00 000 01'+i,
  address:(12+i*7)+' Rue des Jasmins, Sfax',saleId:'docs-sale-'+i,scheduled:date(now+(i<3?0:-day)),status,createdAt:new Date(now-(i+3)*hour),updatedAt:new Date(now-i*hour),updatedBy:'owner',createdBy:'owner'});
const materials=[['Soy wax','kg',18000,24000],['Cotton wick','each',150,420],['Glass jar','each',1200,180],['Lavender oil','l',96000,1800]];
for(const [i,[name,unit,cost,quantity]] of materials.entries())await put('rawMaterials/docs-'+i,{name,supplier:suppliers[i],store:'main',unit,cost,quantity,event:'docs'});
for(let i=0;i<7;i++){
  const jars=20+i*2,extra=i===4?2600:120+i*30;
  await put('productionRuns/docs-'+i,{actor:'owner',store:'main',product:products[i].id,output:'Lavender candle',quantity:jars,note:'',createdAt:new Date(now-i*day-hour),
    inputs:[{id:'docs-0',name:'Soy wax',unit:'kg',cost:18000,used:jars*180+extra,scrap:extra},{id:'docs-2',name:'Glass jar',unit:'each',cost:1200,used:jars+i%2,scrap:i%2}]});
}
console.log('Demo pages filled.');
