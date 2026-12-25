import {useEffect,useRef,useState,type FormEvent} from 'react';
import {collection,onSnapshot,query,runTransaction,serverTimestamp,setDoc,where,type Timestamp} from 'firebase/firestore';
import {language,tr} from '../../../packages/contracts/language';
import {canDo,storeDoc,type Membership,type Sale} from '../../../packages/contracts/model';
import {db,Icon,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';

const statuses={pending:'Pending',out:'Out for delivery',delivered:'Delivered',cancelled:'Cancelled'} as const;
type Status=keyof typeof statuses;
type Worker=Membership & {id:string;name?:string;email?:string};
type DeliveryRecord={
  id:string;store:string;assignee:string;assigneeName:string;customer:string;phone:string;address:string;scheduled:string;
  saleId:string;status:Status;updatedAt:Timestamp;
};
type Location={id:string;name:string};
type DeliveryBridge={requestDeliveryAlerts?:()=>void;notifyDelivery?:(id:string,french:boolean)=>void};

export function Delivery({session,locations,sales=[],onReceipt}:{session:Session;locations:Location[];sales?:Sale[];onReceipt?:(id:string)=>void}){
  const {bid,user,member,business}=session;
  const owner=member.role==='owner';
  const homeStore=member.store??'main';
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:business.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format();
  const [rows,setRows]=useState<DeliveryRecord[]>();
  const [workers,setWorkers]=useState<Worker[]>([]);
  const [store,setStore]=useState(owner?'':homeStore);
  const [formStore,setFormStore]=useState(locations[0]?.id??homeStore);
  const [status,setStatus]=useState<Status|'all'>('all');
  const [day,setDay]=useState('');
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState('');
  const [saleId,setSaleId]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [permission,setPermission]=useState(()=>typeof Notification==='undefined'?'unavailable':Notification.permission);
  const native=(window as Window&{OrdoPhone?:DeliveryBridge}).OrdoPhone;
  const alertKey='ordo:delivery-alerts:'+bid+':'+user.uid;
  const known=useRef<Set<string>|undefined>(undefined);
  const nativeAlerts=useRef(false);
  const task=useTask();

  useEffect(()=>{
    if(owner||!native?.requestDeliveryAlerts)return;
    const sync=(event:Event)=>{
      const enabled=(event as CustomEvent<string>).detail==='true';
      nativeAlerts.current=enabled;
      try{localStorage.setItem(alertKey,String(enabled));}catch{/* In-app alerts are still available. */}
      setPermission(enabled?'granted':'denied');
    };
    window.addEventListener('ordo:delivery-alerts',sync);
    try{nativeAlerts.current=localStorage.getItem(alertKey)==='true';}catch{nativeAlerts.current=false;}
    setPermission(nativeAlerts.current?'granted':'default');
    return ()=>window.removeEventListener('ordo:delivery-alerts',sync);
  },[owner,native,alertKey]);

  useEffect(()=>{
    const ref=collection(db,'businesses',bid,'deliveries');
    const source=owner?ref:query(ref,where('store','==',homeStore),where('assignee','==',user.uid));
    known.current=undefined;
    return onSnapshot(source,{includeMetadataChanges:true},snapshot=>{
      const data=snapshot.docs.filter(doc=>!doc.metadata.hasPendingWrites).map(doc=>({id:doc.id,...doc.data()} as DeliveryRecord));
      setRows(data);setError('');
      if(owner||snapshot.metadata.fromCache)return;
      const old=known.current;
      known.current=new Set(data.map(row=>row.id));
      if(!old)return;
      for(const row of data.filter(row=>row.status==='pending'&&!old.has(row.id))){
        setNotice(tr("New delivery assigned")+' · '+refLabel(row.id));
        if(native?.notifyDelivery&&nativeAlerts.current){
          native.notifyDelivery(row.id,language()==='fr');
        }else if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
          void navigator.serviceWorker?.ready.then(registration=>registration.showNotification(tr("New delivery assigned"),{
            body:tr("Open Delivery to see your assignment."),tag:'ordo-delivery-'+row.id,data:{url:'/#/delivery'},
          })).catch(()=>{});
        }
      }
    },()=>{setRows(undefined);setError('Deliveries could not be loaded.');});
  },[bid,user.uid,owner,homeStore,native,alertKey]);

  useEffect(()=>{
    if(!owner)return;
    return onSnapshot(collection(db,'businesses',bid,'members'),snap=>{
      setWorkers(snap.docs.map(doc=>({id:doc.id,...doc.data()} as Worker))
        .filter(worker=>worker.active&&worker.role==='cashier'&&canDo(worker,'delivery')));
    },()=>setError('Delivery workers could not be loaded.'));
  },[bid,owner]);

  const scoped=(rows??[]).filter(row=>(!store||row.store===store)&&(!day||row.scheduled===day));
  const counts=Object.fromEntries((Object.keys(statuses) as Status[]).map(key=>[key,scoped.filter(row=>row.status===key).length]));
  const visible=scoped.filter(row=>status==='all'||row.status===status).sort((a,b)=>a.scheduled.localeCompare(b.scheduled)||b.updatedAt.toMillis()-a.updatedAt.toMillis());
  const current=visible.find(row=>row.id===selected);
  const available=workers.filter(worker=>(worker.store??'main')===formStore);
  const linkedSale=sales.find(sale=>sale.id===saleId);

  function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const value=(field:string)=>String(data.get(field)??'').trim();
    const assignee=available.find(worker=>worker.id===value('assignee'));
    if(!assignee)return;
    void task.run(async()=>{
      await setDoc(storeDoc(db,bid,'deliveries',crypto.randomUUID()),{
        store:formStore,assignee:assignee.id,assigneeName:assignee.name??'',customer:value('customer'),
        phone:value('phone'),address:value('address'),saleId,scheduled:value('scheduled'),status:'pending',
        createdBy:user.uid,updatedBy:user.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),
      });
      setOpen(false);setSaleId('');setStore(formStore);setDay('');setStatus('pending');
    });
  }
  function transition(row:DeliveryRecord,next:Status){
    const ref=storeDoc(db,bid,'deliveries',row.id);
    void task.run(()=>runTransaction(db,async tx=>{
      const saved=(await tx.get(ref)).data() as DeliveryRecord|undefined;
      if(saved?.status===next)return;
      if(saved?.status!==row.status)throw Error('This delivery changed. Reload it before updating.');
      tx.update(ref,{status:next,updatedBy:user.uid,updatedAt:serverTimestamp()});
    }));
  }

  return <section className="module-page delivery-workspace">
    <div className="module-heading"><h1>{tr("Delivery")}</h1>
      {owner&&<button className="primary" onClick={()=>{setOpen(!open);setSaleId('');}}><Icon name={open?'close':'plus'}/> {tr(open?'Cancel':'New delivery')}</button>}
    </div>
    {(error||task.message)&&<p className="error" role="alert">{tr(error||task.message)}</p>}
    {!owner&&notice&&<div className="panel row between" role="status"><strong>{notice}</strong><button className="flat" onClick={()=>setNotice('')}>{tr("Dismiss")}</button></div>}
    {!owner&&permission==='default'&&(native?.requestDeliveryAlerts||'serviceWorker' in navigator)&&
      <button className="flat delivery-alerts" onClick={()=>native?.requestDeliveryAlerts?native.requestDeliveryAlerts():void Notification.requestPermission().then(setPermission)}>{tr("Enable delivery alerts")}</button>}
    {open&&owner&&<form className="panel module-card" onSubmit={create}>
      <h2>{tr("New delivery")}</h2>
      <div className="form-fields">
        <label>{tr("Store")}<select value={formStore} onChange={e=>{setFormStore(e.target.value);setSaleId('');}}>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
        <label>{tr("Delivery worker")}<select key={formStore} name="assignee" required defaultValue=""><option value="" disabled>{tr("Select worker")}</option>{available.map(worker=><option value={worker.id} key={worker.id}>{worker.name||worker.email||worker.id}</option>)}</select></label>
        <label>{tr("Scheduled date")}<input type="date" name="scheduled" required defaultValue={today}/></label>
        <label>{tr("Linked receipt")}<select value={saleId} onChange={e=>setSaleId(e.target.value)}><option value="">{tr("None")}</option>
          {sales.filter(sale=>(sale.store??'main')===formStore).sort((a,b)=>b.createdAt.toMillis()-a.createdAt.toMillis()).slice(0,100)
            .map(sale=><option key={sale.id} value={sale.id}>{refLabel(sale.id)} · {sale.customer||sale.name}</option>)}</select></label>
        <label>{tr("Customer name")}<input key={'name-'+saleId} name="customer" required maxLength={120} defaultValue={linkedSale?.customer}/></label>
        <label>{tr("Phone")}<input key={'phone-'+saleId} type="tel" name="phone" maxLength={40} defaultValue={linkedSale?.customerPhone}/></label>
      </div>
      <label>{tr("Delivery address")}<textarea name="address" rows={2} required maxLength={300}/></label>
      {!available.length&&<p className="quiet">{tr("Give a worker at this store access to Delivery before assigning a delivery.")}</p>}
      <button className="primary" disabled={task.busy||!available.length}>{tr("Assign delivery")}</button>
    </form>}
    <div className="panel module-filters">
      {owner&&<label>{tr("Store")}<select value={store} onChange={e=>setStore(e.target.value)}><option value="">{tr("All stores")}</option>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>}
      <label>{tr("Scheduled date")}<input type="date" value={day} onChange={event=>setDay(event.target.value)}/></label>
      <label>{tr("Status")}<select value={status} onChange={e=>setStatus(e.target.value as Status|'all')}><option value="all">{tr("All statuses")}</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{tr(label)}</option>)}</select></label>
    </div>
    <div className="module-metrics">{(Object.keys(statuses) as Status[]).map(key=><button type="button" key={key} className={'panel module-metric delivery-metric '+key} aria-pressed={status===key} onClick={()=>setStatus(status===key?'all':key)}>
      <span>{tr(statuses[key])}</span><strong>{rows?counts[key]:'—'}</strong>
      <span className="delivery-meter" aria-hidden="true"><span style={{width:(scoped.length?100*counts[key]/scoped.length:0)+'%'}}/></span>
    </button>)}</div>
    {current&&<article className="panel module-card">
      <div className="row between wrap"><h2>{current.customer}</h2><span className="tag">{tr(statuses[current.status])}</span></div>
      <dl className="detail"><dt>{tr("Delivery address")}</dt><dd>{current.address}</dd>
        {current.phone&&<><dt>{tr("Phone")}</dt><dd><a href={'tel:'+current.phone.replace(/[^+0-9]/g,'')}>{current.phone}</a></dd></>}
        <dt>{tr("Scheduled date")}</dt><dd>{current.scheduled}</dd>
        {owner&&<><dt>{tr("Delivery worker")}</dt><dd>{current.assigneeName||workers.find(worker=>worker.id===current.assignee)?.email||'—'}</dd></>}
        <dt>{tr("Updated")}</dt><dd>{time(current.updatedAt,business)}</dd>
      </dl>
      <div className="row wrap">
        {owner&&current.saleId&&onReceipt&&<button onClick={()=>onReceipt(current.saleId)}>{tr("Open receipt")}</button>}
        {current.status==='pending'&&<button className="primary" disabled={task.busy} onClick={()=>transition(current,'out')}>{tr("Start delivery")}</button>}
        {current.status==='out'&&<button className="primary" disabled={task.busy} onClick={()=>transition(current,'delivered')}>{tr("Mark delivered")}</button>}
        {owner&&(current.status==='pending'||current.status==='out')&&<button className="danger" disabled={task.busy} onClick={()=>transition(current,'cancelled')}>{tr("Cancel delivery")}</button>}
      </div>
    </article>}
    <section className="panel module-card"><h2>{tr(owner?"Delivery queue":"My deliveries")}</h2>
      {rows?visible.length?<div className="lines">{visible.map(row=><button key={row.id} className="list-button" aria-expanded={selected===row.id} onClick={()=>{setSelected(selected===row.id?'':row.id);setNotice('');}}>
        <span><strong>{row.customer}</strong><br/><small>{row.scheduled} · {row.address}</small></span><span className="tag">{tr(statuses[row.status])}</span>
      </button>)}</div>:<p className="empty">{tr("No deliveries match these filters.")}</p>:!error&&<p role="status">{tr("Loading deliveries…")}</p>}
    </section>
  </section>;
}
