import {useEffect,useRef,useState,type FormEvent} from 'react';
import {collection,onSnapshot,query,where,runTransaction,serverTimestamp,type Timestamp} from 'firebase/firestore';
import {money,parseMoney,stockDoc,storeDoc,type Product,type Stock} from '../../../packages/contracts/model';
import {activity} from '../../../packages/contracts/activity';
import {parseVatRate,tunisiaVatRates} from '../../../packages/contracts/vat';
import {db,Icon,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';
import {tr} from '../../../packages/contracts/language';
import {SupplierInput} from './Suppliers';
import {addMaterialEntry,decimalUnit,materialEntry,materialHeaders,materialUnits as unitNames,type MaterialUnit as Unit} from '../../../packages/contracts/inventory';
import {CsvImport} from './CsvImport';

type Material={id:string;name:string;supplier:string;store:string;unit:Unit;customUnit?:string;quantity:number;cost:number;event:string};
type Input={id:string;name:string;unit:Unit;customUnit?:string;used:number;scrap:number;cost:number};
type Operation={id:string;actor:string;store:string;inputs:Input[];output:string;product:string;quantity:number;note:string;createdAt:Timestamp};
type Location={id:string;name:string};
const quantity=(value:number,unit:Unit)=>decimalUnit(unit)?value/1000:value;
const unitLabel=(unit:Unit,customUnit?:string)=>unit==='custom'?customUnit??tr(unitNames.custom):tr(unitNames[unit]);
const materialCost=(value:number,line:Input)=>Math.round(quantity(value,line.unit)*line.cost);
const operationLabel=(id:string)=>id.length<=14?id.toUpperCase():refLabel(id);
const dayKey=(date:Date,timezone:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:timezone}).format(date);

export function Manufacturing({session,stores,products,online,initialStore}:{session:Session;stores:Location[];products:Product[];online:boolean;initialStore:string}){
  const {bid,business,user}=session;
  const owner=session.member.role==='owner';
  const [materials,setMaterials]=useState<Material[]>([]);
  const [operations,setOperations]=useState<Operation[]>([]);
  const [workers,setWorkers]=useState<Record<string,string>>({});
  const [store,setStore]=useState(initialStore);
  const [view,setView]=useState<'home'|'add'|'run'|'import'>('home');
  const [material,setMaterial]=useState('');
  const [receivingUnit,setReceivingUnit]=useState<Material['unit']>('each');
  const [customUnit,setCustomUnit]=useState('');
  const [wasteMetric,setWasteMetric]=useState<'rate'|'cost'>('rate');
  const [finishedItem,setFinishedItem]=useState('');
  const [vatRate,setVatRate]=useState('');
  const [inputIds,setInputIds]=useState([0]);
  const [period,setPeriod]=useState(()=>dayKey(new Date(),business.timezone).slice(0,7));
  const [group,setGroup]=useState<'day'|'month'>('month');
  const [detail,setDetail]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const operationId=useRef('');
  const task=useTask();
  useEffect(()=>{
    const failed=()=>setError('Manufacturing data could not be loaded.');
    const scoped=(name:string)=>{
      const source=collection(db,'businesses',bid,name);
      return owner?source:query(source,where('store','==',initialStore));
    };
    const stopMaterials=onSnapshot(scoped('rawMaterials'),s=>setMaterials(s.docs.map(d=>({id:d.id,...d.data()} as Material))),failed);
    const stopOperations=onSnapshot(scoped('productionRuns'),s=>setOperations(s.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>({id:d.id,...d.data()} as Operation))),failed);
    const stopWorkers=owner?onSnapshot(collection(db,'businesses',bid,'members'),s=>setWorkers(
      Object.fromEntries(s.docs.map(row=>[row.id,row.data().name||(row.data().role==='owner'?tr("Owner"):row.data().email)||row.id]))),()=>{}):undefined;
    return ()=>{stopMaterials();stopOperations();stopWorkers?.();};
  },[bid,owner,initialStore]);
  const available=materials.filter(row=>row.store===store);
  const depleted=available.filter(row=>row.quantity===0);
  const selectedMaterial=available.find(row=>row.id===material);
  const selectedUnit=selectedMaterial?.unit??receivingUnit;
  const list=operations.filter(row=>row.store===store&&(!period||dayKey(row.createdAt.toDate(),business.timezone).startsWith(period)))
    .sort((a,b)=>b.createdAt.toMillis()-a.createdAt.toMillis());
  const selected=list.find(row=>row.id===detail);
  const wasteRows=list.map(run=>{
    const cost=run.inputs.reduce((sum,line)=>sum+materialCost(line.scrap,line),0);
    const withdrawn=run.inputs.reduce((sum,line)=>sum+materialCost(line.used,line),0);
    return {run,cost,rate:withdrawn?100*cost/withdrawn:0};
  });
  const rates=wasteRows.map(row=>row.rate).sort((a,b)=>a-b);
  const middle=Math.floor(rates.length/2);
  const typical=rates.length%2?rates[middle]:((rates[middle-1]??0)+(rates[middle]??0))/2;
  const reviewAt=Math.max(5,2*typical);
  const wasteMax=Math.max(1,...wasteRows.map(row=>row[wasteMetric]));
  const materialTotals=new Map<string,Input>();
  for(const item of list.flatMap(row=>row.inputs)){
    const current=materialTotals.get(item.id);
    materialTotals.set(item.id,{...item,used:item.used+(current?.used??0),scrap:item.scrap+(current?.scrap??0)});
  }
  const storeField=<label>{tr("Store")}<select disabled={!owner} value={store} onChange={e=>{setStore(e.target.value);setMaterial('');setDetail('');}}>{stores.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>;
  const number=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
  const rateFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:1});
  const displayQuantity=(value:number,unit:Unit,custom?:string)=>number.format(quantity(value,unit))+' '+unitLabel(unit,custom);
  function submit(e:FormEvent<HTMLFormElement>,action:(data:FormData)=>Promise<void>){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    void task.run(async()=>{setNotice('');await action(data);setView('home');});
  }
  const field=(data:FormData,key:string)=>String(data.get(key)??'').trim();
  function units(value:string,unit:Material['unit']){
    if(!value)throw Error('Enter a quantity.');
    const n=decimalUnit(unit)?parseMoney(value,3):(/^\d+$/.test(value)?Number(value):NaN);
    if(!Number.isSafeInteger(n)||n<0||n>1_000_000_000)throw Error('Check the material quantity.');
    return n;
  }
  async function receive(data:FormData){
    const existing=available.find(row=>row.id===material);
    if(!existing){
      const entry=materialEntry([field(data,'name'),field(data,'supplier'),receivingUnit,receivingUnit==='custom'?customUnit.trim():'',
        field(data,'cost'),field(data,'quantity')],business.exponent);
      await addMaterialEntry(db,bid,user.uid,store,entry);
      setNotice(tr("Raw material added."));
      return;
    }
    const delivered=units(field(data,'quantity'),existing.unit);
    if(!delivered)throw Error('Enter a quantity.');
    const ref=storeDoc(db,bid,'rawMaterials',existing.id);
    await runTransaction(db,async tx=>{
      const latest=(await tx.get(ref)).data() as Material|undefined;
      if(!latest||latest.quantity+delivered>1_000_000_000)throw Error('Check the material quantity.');
      const event=activity(db,bid,user.uid,'Material received',latest.name,store,delivered);
      tx.set(...event);
      tx.update(ref,{quantity:latest.quantity+delivered,event:event[0].id});
    });
    setNotice(tr("Raw material added."));
  }
  async function manufacture(data:FormData){
    const good=units(field(data,'good'),'each');
    const note=field(data,'note');
    const creating=field(data,'output')==='new';
    const run=operationId.current;
    const sku=run.toUpperCase();
    const name=field(data,'finishedName');
    const output=creating?{id:'sku_'+sku,name}:products.find(row=>row.id===field(data,'output')&&row.active);
    if(good>1_000_000||(!good&&note.length<3)||(!output&&good)||(creating&&(!name||!good)))
      throw Error('Choose a finished item or explain an operation with zero output.');
    const newProduct=creating?{
      name,sku,barcode:'',category:field(data,'finishedCategory'),unit:'each',price:parseMoney(field(data,'sellingPrice'),business.exponent),
      vatRateBps:parseVatRate(vatRate==='custom'?field(data,'customVat'):vatRate),active:true,version:1,
    }:undefined;
    if(newProduct&&(newProduct.price<1||newProduct.price>100_000_000))throw Error('Enter a selling price in range.');
    const planned=inputIds.map(index=>{
      const row=available.find(r=>r.id===field(data,'input-'+index));
      if(!row)throw Error('Choose a raw material.');
      const used=units(field(data,'used-'+index),row.unit),scrap=units(field(data,'scrap-'+index),row.unit);
      if(used<=0||scrap>used)throw Error('Scrap cannot be greater than the material withdrawn.');
      return {row,used,scrap};
    });
    if(new Set(planned.map(input=>input.row.id)).size!==planned.length)throw Error('Enter each material once.');
    const runRef=storeDoc(db,bid,'productionRuns',run);
    await runTransaction(db,async tx=>{
      if((await tx.get(runRef)).exists())return;
      const inputs=await Promise.all(planned.map(async({row,used,scrap})=>{
        const ref=storeDoc(db,bid,'rawMaterials',row.id);
        const latest=(await tx.get(ref)).data() as Material|undefined;
        if(!latest||latest.store!==store||latest.quantity<used)throw Error('There is insufficient raw material.');
        return {ref,latest,line:{id:row.id,name:latest.name,unit:latest.unit,...(latest.customUnit?{customUnit:latest.customUnit}:{}),cost:latest.cost,used,scrap}};
      }));
      const finished=output&&good?stockDoc(db,bid,store,output.id):undefined;
      const latest=finished?(await tx.get(finished)).data() as Stock|undefined:undefined;
      const productRef=output?storeDoc(db,bid,'products',output.id):undefined;
      const currentProduct=productRef?(await tx.get(productRef)).data():undefined;
      if(output&&good&&(creating?!!currentProduct:!currentProduct?.active||currentProduct.name!==output.name))
        throw Error('The finished item changed. Reopen the production form.');
      const totalCost=inputs.reduce((sum,input)=>sum+materialCost(input.line.used,input.line),0);
      if(finished&&output){
        const count=(latest?.quantity??0)+good;
        const previousCost=latest?.costRef?(await tx.get(storeDoc(db,bid,'stockCosts',latest.costRef))).data()?.unitCost:undefined;
        const unitCost=previousCost===undefined?Math.round(totalCost/good):Math.round((totalCost+previousCost*(latest?.quantity??0))/count);
        if(count>1_000_000||unitCost>100_000_000)throw Error('The resulting stock quantity or cost is too large.');
        if(productRef&&newProduct)tx.set(productRef,newProduct);
        tx.set(storeDoc(db,bid,'stockCosts',run),{product:output.id,store,unitCost});
        if(latest){
          tx.set(storeDoc(db,bid,'stockCounts',run),{actor:user.uid,store,product:output.id,quantity:count,prior:latest.quantity,
            version:latest.version,reason:'Production '+refLabel(run),createdAt:serverTimestamp(),low:false});
          tx.update(finished,{quantity:count,version:latest.version+1,kind:'count',ref:run,costRef:run,updatedAt:serverTimestamp()});
        }else tx.set(finished,{quantity:count,threshold:0,version:1,costRef:run});
      }
      tx.set(runRef,{actor:user.uid,store,inputs:inputs.map(input=>input.line),product:output?.id??'',output:good?output?.name??'':'',quantity:good,note,createdAt:serverTimestamp()});
      inputs.forEach(({ref,latest,line})=>tx.update(ref,{quantity:latest.quantity-line.used,event:run}));
      const [,entry]=activity(db,bid,user.uid,'Production completed',good?output?.name??'':'Scrapped run',store,good);
      tx.set(storeDoc(db,bid,'activity',run),entry);
    });
    setNotice(good?tr("Finished items added to stock.") : tr("Scrapped production recorded."));
    setDetail(run);
  }
  return <div className="module-page">
    <div className="module-heading"><h1>{tr("Manufacturing")}</h1><div className="module-actions">
      {owner&&<button onClick={()=>setView(view==='import'?'home':'import')}>{tr(view==='import'?"Back":"Batch import")}</button>}
      {owner&&<button onClick={()=>{if(view!=='add'){setView('add');setMaterial('');setReceivingUnit('each');setCustomUnit('');}}}><Icon name="plus"/> {tr("Add")}</button>}
      <button className="primary" onClick={()=>{if(view!=='run'){operationId.current=crypto.randomUUID();setFinishedItem('');setVatRate('');setInputIds([0]);setView('run');}}}><Icon name="manufacturing"/> {tr("Manufacture")}</button>
    </div></div>
    {(task.message||error)&&<p className="error" role="alert">{tr(task.message||error)}</p>}
    {notice&&<p className="ok" role="status">{notice}</p>}
    {depleted.length>0&&<section className="panel stack" aria-live="polite">
      <h2><Icon name="stock"/> {tr("Materials out of stock")}</h2>
      <p>{depleted.map(row=>row.name).join(' · ')}</p>
    </section>}
    {view!=='home'&&<div className="panel module-filters">{storeField}</div>}
    {view==='import'&&owner&&<CsvImport key={store} headers={materialHeaders} filename="ordo-materials-template.csv" store={store} online={online}
      parse={cells=>materialEntry(cells,business.exponent)} save={(entry,key)=>addMaterialEntry(db,bid,user.uid,store,entry,key)}
      help="Use a unit code: each, roll, kg, g, l, ml, m, box, bag, or custom. Supplier is optional. Fill custom_unit only for a custom unit."/>}
    {view==='add'&&<form className="panel stack module-card module-form" onSubmit={e=>submit(e,receive)}>
      <div className="module-card-heading"><Icon name="stock"/><h2>{tr("Receive raw material")}</h2></div>
      <label>{tr("Material")}<select value={material} onChange={e=>setMaterial(e.target.value)}><option value="">{tr("New material")}</option>
        {available.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      {!material&&<div className="item-fields"><label>{tr("Item name")}<input name="name" required maxLength={100}/></label>
        <SupplierInput bid={bid}/>
        <label>{tr("Unit")}<select value={receivingUnit} onChange={e=>setReceivingUnit(e.target.value as Material['unit'])}>
          {Object.entries(unitNames).map(([key,label])=><option key={key} value={key}>{tr(label)}</option>)}
        </select></label>
        {receivingUnit==='custom'&&<label>{tr("Custom unit name")}<input value={customUnit} onChange={e=>setCustomUnit(e.target.value)} required maxLength={24}/></label>}
        <label>{tr("Purchase price per unit")} ({unitLabel(selectedUnit,selectedMaterial?.customUnit??customUnit)})<input name="cost" inputMode="decimal" required/></label></div>}
      <label>{tr("Quantity received")} ({unitLabel(selectedUnit,selectedMaterial?.customUnit??customUnit)})<input name="quantity" inputMode={decimalUnit(selectedUnit)?'decimal':'numeric'} required/></label>
      <div className="row wrap"><button className="primary" disabled={task.busy||!online}>{tr("Add")}</button><button type="button" onClick={()=>setView('home')}>{tr("Cancel")}</button></div>
    </form>}
    {view==='run'&&<form className="panel stack module-card module-form" onSubmit={e=>submit(e,manufacture)}>
      <div className="module-card-heading"><Icon name="manufacturing"/><h2>{tr("Materials used")}</h2></div>
      {inputIds.map(index=><fieldset key={index} className="item-fields"><legend>{tr("Raw material")}</legend>
        <label>{tr("Material")}<select name={'input-'+index} required><option value="">{tr("Choose a material")}</option>{available.map(row=>
          <option key={row.id} value={row.id}>{row.name} · {displayQuantity(row.quantity,row.unit,row.customUnit)}</option>)}</select></label>
        <label>{tr("Quantity withdrawn")}<input name={'used-'+index} inputMode="decimal" required/></label>
        <label>{tr("Scrap")}<input name={'scrap-'+index} inputMode="decimal" defaultValue="0" required/></label>
        {inputIds.length>1&&<button type="button" onClick={()=>setInputIds(inputIds.filter(id=>index!==id))}>{tr("Remove")}</button>}
      </fieldset>)}
      {inputIds.length<3&&<button type="button" onClick={()=>setInputIds([...inputIds,Math.max(...inputIds)+1])}>{tr("Add material")}</button>}
      <h2>{tr("Finished stock")}</h2>
      <div className="item-fields"><label>{tr("Finished item")}<select name="output" value={finishedItem} onChange={e=>setFinishedItem(e.target.value)}>
        <option value="">{tr("No finished item")}</option>{owner&&<option value="new">{tr("Create a finished item")}</option>}
        {products.filter(row=>row.active).sort((a,b)=>a.name.localeCompare(b.name)).map(row=><option value={row.id} key={row.id}>{row.name}</option>)}</select></label>
        <label>{tr("Sellable output (Qté)")}<input name="good" type="number" min="0" max="1000000" step="1" required/></label></div>
      {finishedItem==='new'&&<fieldset className="item-fields"><legend>{tr("New finished item")}</legend>
        <label>{tr("Item name")}<input name="finishedName" maxLength={120} required/></label>
        <label>{tr("Category")}<input name="finishedCategory" maxLength={80}/></label>
        <label>{tr("Selling price (TTC)")} ({business.currency})<input name="sellingPrice" inputMode="decimal" required/></label>
        <label>{tr("TVA rate")}<select value={vatRate} onChange={event=>setVatRate(event.target.value)} required>
          <option value="" disabled>{tr("Choose a TVA rate.")}</option><option value="0">{tr("No TVA")}</option>
          {tunisiaVatRates.map(rate=><option value={rate} key={rate}>{rate}%</option>)}<option value="custom">{tr("Custom")}</option>
        </select></label>
        {vatRate==='custom'&&<label>{tr("Custom TVA rate (%)")}<input name="customVat" inputMode="decimal" required/></label>}
      </fieldset>}
      <label>{tr("Scrap or production notes")}<input name="note" maxLength={240}/></label>
      <div className="row wrap"><button className="primary" disabled={!online||task.busy||!available.length}>{tr("Add to stock")}</button><button type="button" onClick={()=>setView('home')}>{tr("Cancel")}</button></div>
    </form>}
    {view==='home'&&<>
      <div className="panel module-filters">{storeField}
        <div className="module-period"><span>{tr("Period")}</span><div className="dashboard-quick-dates" role="group" aria-label={tr("Period")}>
          <button aria-pressed={group==='day'} onClick={()=>{setGroup('day');setPeriod(dayKey(new Date(),business.timezone));}}>{tr("Daily")}</button>
          <button aria-pressed={group==='month'} onClick={()=>{setGroup('month');setPeriod(dayKey(new Date(),business.timezone).slice(0,7));}}>{tr("Monthly")}</button>
        </div></div>
        <label>{tr(group==='day'?"Day":"Month")}<input type={group==='day'?'date':'month'} value={period} onChange={e=>setPeriod(e.target.value)}/></label>
        <button className="flat module-inline" onClick={()=>setPeriod('')} aria-pressed={!period}>{tr("All dates")}</button>
      </div>
      <section className="module-metrics" aria-label={tr("Key metrics")}>
        {[['Operations',number.format(list.length),'history'],['Sellable units',number.format(list.reduce((sum,row)=>sum+row.quantity,0)),'stock'],
          ['Runs to review',number.format(wasteRows.filter(row=>row.rate>=reviewAt).length),'scrap'],
          ['Waste cost',money(wasteRows.reduce((sum,row)=>sum+row.cost,0),business),'finances']].map(([label,value,icon])=>
          <button className="panel module-metric" type="button" key={label} onClick={()=>{setDetail('');document.getElementById(icon==='scrap'||label==='Waste cost'?'production-waste':'production-logs')?.scrollIntoView({block:'start',behavior:'smooth'});}}>
            <span className="module-icon"><Icon name={icon}/></span><span>{tr(label)}</span><strong>{value}</strong>
          </button>)}
      </section>
      <section className="panel module-card" id="production-waste">
        <div className="row between wrap"><div className="module-card-heading"><Icon name="scrap"/><h2>{tr("Waste per operation")}</h2></div>
          <div className="dashboard-quick-dates"><button aria-pressed={wasteMetric==='rate'} onClick={()=>setWasteMetric('rate')}>{tr("Waste rate")}</button><button aria-pressed={wasteMetric==='cost'} onClick={()=>setWasteMetric('cost')}>{tr("Waste cost")}</button></div></div>
        {wasteRows.length>0&&<p className="quiet">{tr("Cost-weighted waste. Review starts at")} {rateFormat.format(reviewAt)}% · {tr("Typical")} {rateFormat.format(typical)}%</p>}
        {!wasteRows.length&&<p className="empty">{tr("No production in this period.")}</p>}
        <div className="module-bars waste-chart">{wasteRows.map(row=><button key={row.run.id} className="list-button customer-chart-row" aria-pressed={row.run.id===detail}
          onClick={()=>{setDetail(row.run.id);document.getElementById('production-logs')?.scrollIntoView({block:'nearest'});}}>
          <span className="row between"><span>{row.run.output||tr("Scrapped run")} · {operationLabel(row.run.id)}<br/><small>{time(row.run.createdAt,business)}</small></span>
          <strong className={row.rate>=reviewAt?'warn':''}>{wasteMetric==='rate'?rateFormat.format(row.rate)+'%':money(row.cost,business)}{row.rate>=reviewAt?' · '+tr("Review"):''}</strong></span>
          <progress className={row.rate>=reviewAt?'waste-exception':''} aria-hidden="true" max={wasteMax} value={row[wasteMetric]}/></button>)}</div>
      </section>
      <div className="module-columns">
        <section className="panel module-card" id="production-logs"><div className="module-card-heading"><Icon name="history"/><h2>{tr("Production log")}</h2></div>
          <div className="lines">{list.map(row=><button className="list-button" key={row.id} aria-expanded={selected?.id===row.id} onClick={()=>setDetail(selected?.id===row.id?'':row.id)}>
            <span><strong>{row.output||tr("Scrapped run")}</strong><br/><small>{time(row.createdAt,business)} · {operationLabel(row.id)}</small></span>
            <span className="module-row-value"><strong>{number.format(row.quantity)}</strong><Icon name="chevron"/></span>
          </button>)}</div>
          {!list.length&&<p className="empty">{tr("No production in this period.")}</p>}
          {selected&&<div className="module-detail stack"><h3>{tr("Operation")} {operationLabel(selected.id)}</h3>
            {owner&&selected.actor&&<p className="quiet">{tr("Recorded by")} · {selected.actor==='sugar-demo-fixture'?tr("Demo sample"):workers[selected.actor]??refLabel(selected.actor)}</p>}
            {selected.inputs.map(line=><div key={line.id}><strong>{line.name}</strong><p className="quiet">{tr("Withdrawn")} {displayQuantity(line.used,line.unit,line.customUnit)} · {tr("Scrap")} {displayQuantity(line.scrap,line.unit,line.customUnit)} · {money(materialCost(line.scrap,line),business)}</p></div>)}
            {selected.note&&<p>{selected.note}</p>}
          </div>}
        </section>
        <section className="panel module-card"><div className="module-card-heading"><Icon name="scrap"/><h2>{tr("Waste by material")}</h2></div>
          {materialTotals.size===0&&<p className="empty">{tr("No waste in this period.")}</p>}
          <div className="module-bars">{Array.from(materialTotals.values()).map(line=><div key={line.id}>
            <div className="row between"><span>{line.name}</span><strong>{displayQuantity(line.scrap,line.unit,line.customUnit)}</strong></div>
            <progress aria-label={line.name} max={line.used} value={line.scrap}/></div>)}</div>
        </section>
      </div>
      <section className="panel module-card"><div className="module-card-heading"><Icon name="stock"/><h2>{tr("Raw materials")}</h2></div>
        {available.length===0&&<p className="empty">{tr("No materials in this store.")}</p>}
        <div className="module-materials">{available.map(row=><div className="module-detail" key={row.id}>
          <span className="quiet">{row.name}</span><strong>{displayQuantity(row.quantity,row.unit,row.customUnit)}</strong>
        </div>)}</div>
      </section>
    </>}
  </div>;
}
