import {useEffect,useId,useState} from 'react';
import {collection,onSnapshot,serverTimestamp,writeBatch} from 'firebase/firestore';
import {storeDoc} from '../../../packages/contracts/model';
import {activity} from '../../../packages/contracts/activity';
import {db,Icon,useTask,type Session} from '../../../packages/contracts/ui';
import {tr} from '../../../packages/contracts/language';

type Supplier={id:string;name:string;email:string;phone:string;address:string;notes:string;active:boolean};
function useSuppliers(bid:string){
  const [rows,setRows]=useState<Supplier[]>();
  const [error,setError]=useState(false);
  useEffect(()=>onSnapshot(collection(db,'businesses',bid,'suppliers'),snapshot=>{
    setRows(snapshot.docs.map(doc=>({id:doc.id,...doc.data()} as Supplier)).sort((a,b)=>a.name.localeCompare(b.name)));
  },()=>setError(true)),[bid]);
  return {rows,error};
}

export function SupplierInput({bid,value,disabled}:{bid:string;value?:string;disabled?:boolean}){
  const list=useId();
  const {rows}=useSuppliers(bid);
  return <label>{tr("Supplier name")}<input name="supplier" maxLength={120} list={list} defaultValue={value} disabled={disabled}/>
    <datalist id={list}>{rows?.filter(row=>row.active).map(row=><option key={row.id} value={row.name}/>)}</datalist></label>;
}

export function Suppliers({session,online}:{session:Session;online:boolean}){
  const {bid,user}=session;
  const {rows,error}=useSuppliers(bid);
  const [selected,setSelected]=useState<string>();
  const [search,setSearch]=useState('');
  const task=useTask();
  const current=rows?.find(row=>row.id===selected);
  const save=async(data:FormData,archive=false)=>{
    const read=(key:string)=>String(data.get(key)??'').trim();
    const name=archive&&current?current.name:read('name');
    if(!name)throw Error('Enter the supplier name.');
    const ref=storeDoc(db,bid,'suppliers',current?.id??crypto.randomUUID());
    const batch=writeBatch(db);
    if(archive&&current)batch.update(ref,{active:!current.active,updatedAt:serverTimestamp()});
    else batch.set(ref,{name,email:read('email'),phone:read('phone'),address:read('address'),notes:read('notes'),
      active:current?.active??true,updatedAt:serverTimestamp()});
    batch.set(...activity(db,bid,user.uid,archive?(current?.active?'Supplier archived':'Supplier restored'):current?'Supplier edited':'Supplier added',name));
    await batch.commit();
    setSelected(ref.id);
  };
  return <div className="module-page">
    <a className="module-inline supplier-shortcut" href="#/workers"><Icon name="back"/> {tr("Workers")}</a>
    <div className="module-heading"><h1>{tr("Suppliers")}</h1><div className="module-actions">
      <button className="primary" disabled={!online} onClick={()=>{task.clear();setSelected('new');}}><Icon name="plus"/> {tr("Add supplier")}</button>
    </div></div>
    {(error||task.message)&&<p className="error" role="alert">{tr(task.message||'Supplier records could not be loaded.')}</p>}
    <div className="module-columns">
      <section className="panel module-card">
        <div className="module-card-heading"><Icon name="stock"/><h2>{tr("Supplier directory")}</h2></div>
        <label>{tr("Search suppliers")}<input type="search" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        <div className="lines">{rows?.filter(row=>row.name.toLowerCase().includes(search.trim().toLowerCase())).map(row=>
          <button className="list-button" key={row.id} aria-pressed={selected===row.id} onClick={()=>{task.clear();setSelected(row.id);}}>
            <span><strong>{row.name}</strong><br/><small>{row.email||row.phone}</small></span>
            <span className="module-row-value">{tr(row.active?"Active":"Archived")}<Icon name="chevron"/></span>
          </button>)}</div>
        {rows?.length===0&&<p className="empty">{tr("No suppliers yet.")}</p>}
      </section>
      {(current||selected==='new')&&<form key={selected} className="panel module-card module-form" onSubmit={event=>{
        event.preventDefault();
        const data=new FormData(event.currentTarget);
        void task.run(()=>save(data));
      }}>
        <h2>{tr(current?"Supplier details":"Add supplier")}</h2>
        <label>{tr("Supplier name")}<input name="name" defaultValue={current?.name} maxLength={120} required/></label>
        <label>{tr("Email")}<input name="email" type="email" defaultValue={current?.email} maxLength={254}/></label>
        <label>{tr("Phone")}<input name="phone" type="tel" defaultValue={current?.phone} maxLength={40}/></label>
        <label>{tr("Address")}<input name="address" defaultValue={current?.address} maxLength={300}/></label>
        <label>{tr("Notes")}<textarea name="notes" defaultValue={current?.notes} maxLength={500}/></label>
        <div className="module-actions"><button className="primary" disabled={!online||task.busy}>{tr("Save supplier")}</button>
          {current&&<button type="button" disabled={!online||task.busy} onClick={()=>void task.run(()=>save(new FormData(),true))}>{tr(current.active?"Archive supplier":"Restore supplier")}</button>}
        </div>
      </form>}
    </div>
  </div>;
}
