import {useEffect,useState} from 'react';
import {collection,onSnapshot,query,where} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {paidAmount,money,type Payment,type Sale} from '../../../packages/contracts/model';
import {readCustomerDetails,saveCustomer,watchCustomers,type Customer,type CustomerDetails} from '../../../packages/contracts/customers';
import {db,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';

export function Customers({session,stores,online,onReceipt}:{session:Session;stores:{id:string;name:string}[];online:boolean;onReceipt:(id:string)=>void}){
  const {bid,business}=session;
  const [store,setStore]=useState('main');
  const [directory,setDirectory]=useState<Customer[]>([]);
  const [sales,setSales]=useState<Sale[]>();
  const [payments,setPayments]=useState<Payment[]>();
  const [search,setSearch]=useState('');
  const [selected,setSelected]=useState('');
  const [details,setDetails]=useState<CustomerDetails>();
  const [error,setError]=useState('');
  const [saved,setSaved]=useState(false);
  const task=useTask();
  const customerIds=new Set(sales?.map(sale=>sale.customerId));
  const rows=directory.filter(row=>row.store===store||customerIds.has(row.id));
  const profile=directory.find(row=>row.id===selected);
  const edit=selected==='new'||!!profile;
  useEffect(()=>{
    setSales(undefined);setError('');
    const failed=()=>setError('Customer data could not be loaded.');
    const stopSales=onSnapshot(query(collection(db,'businesses',bid,'sales'),where('store','==',store)),snapshot=>
      setSales(snapshot.docs.map(d=>({id:d.id,...d.data()} as Sale)).filter(sale=>!!sale.customerId)),failed);
    return stopSales;
  },[bid,store]);
  useEffect(()=>watchCustomers(db,bid,'',setDirectory,()=>setError('Customer data could not be loaded.')),[bid]);
  useEffect(()=>onSnapshot(collection(db,'businesses',bid,'payments'),snapshot=>
    setPayments(snapshot.docs.map(d=>({id:d.id,...d.data()} as Payment))),()=>setError('Customer payments could not be loaded.')),[bid]);
  useEffect(()=>{
    setDetails(undefined);setSaved(false);
    if(!selected||selected==='new')return;
    let active=true;
    void readCustomerDetails(db,bid,selected).then(data=>{if(active)setDetails(data);},()=>{if(active)setError('Customer details could not be loaded.');});
    return ()=>{active=false;};
  },[bid,selected]);
  const amount=(value:number)=>money(value,business);
  const transactions=(sales??[]).map(sale=>({sale,paid:paidAmount(sale,payments??[])}));
  const billed=transactions.reduce((sum,row)=>sum+row.sale.total,0);
  const collected=transactions.reduce((sum,row)=>sum+row.paid,0);
  const balances=new Map<string,number>();
  for(const {sale,paid} of transactions)if(sale.customerId)balances.set(sale.customerId,(balances.get(sale.customerId)??0)+Math.max(0,sale.total-paid));
  const outstanding=rows.filter(row=>(balances.get(row.id)??0)>0).sort((a,b)=>(balances.get(b.id)??0)-(balances.get(a.id)??0)).slice(0,6);
  const top=balances.get(outstanding[0]?.id)??0;
  const ready=!!sales&&!!payments;
  return <div className="stack">
    <div className="row between wrap"><h1>{tr("Customers")}</h1>{!selected&&<button className="primary" disabled={!online} onClick={()=>setSelected('new')}>{tr("Add customer")}</button>}</div>
    {error&&<p className="error" role="alert">{tr(error)}</p>}
    <label className="store-picker">{tr("Store")}<select value={store} onChange={e=>{setSelected('');setStore(e.target.value);}}>{stores.map(location=><option value={location.id} key={location.id}>{location.name}</option>)}</select></label>
    {edit&&<>
      <button className="flat" onClick={()=>{setSelected('');task.clear();}}>{tr("All customers")}</button>
      {(selected==='new'||details)?<form className="panel dashboard-card stack" key={selected} onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget);
        const text=(key:string)=>String(data.get(key)??'').trim();
        void task.run(async()=>{
          const updated=await saveCustomer(db,bid,profile?.store??store,text('name'),{phone:text('phone'),address:text('address'),notes:text('notes')},profile,session.user.uid);
          if(!profile)setSelected(updated.id);
          setSaved(true);
        });
      }}>
        <h2>{tr(selected==='new'?"Add customer":"Customer profile")}</h2>
        <label>{tr("Customer name")}<input name="name" defaultValue={profile?.name} maxLength={120} required/></label>
        <label>{tr("Phone")}<input name="phone" type="tel" defaultValue={details?.phone} maxLength={40}/></label>
        <label>{tr("Address")}<input name="address" defaultValue={details?.address} maxLength={300}/></label>
        <label>{tr("Notes")}<textarea name="notes" defaultValue={details?.notes} maxLength={500}/></label>
        {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
        {saved&&<p className="ok" role="status">{tr("Customer saved.")}</p>}
        <button className="primary" disabled={!online||task.busy}>{tr("Save customer")}</button>
      </form>:<p role="status">{tr("Loading customer…")}</p>}
      {profile&&<section className="panel stack dashboard-card">
        <h2>{tr("Customer receipts")}</h2>
        <div className="lines">{transactions.filter(row=>row.sale.customerId===profile.id).sort((a,b)=>b.sale.createdAt.toMillis()-a.sale.createdAt.toMillis()).map(({sale,paid})=>
          <button className="list-button" key={sale.id} onClick={()=>onReceipt(sale.id)}><span>{refLabel(sale.id)} · {time(sale.createdAt,business)}</span>
            <strong>{paid<sale.total?tr("Balance due")+' '+amount(sale.total-paid):amount(sale.total)}</strong></button>)}</div>
      </section>}
    </>}
    {!selected&&<>
      <section className="dashboard-metrics" aria-label={tr("Key metrics")}>
        {[['Customers',String(rows.length)],['Customer sales',ready?amount(billed):'—'],['Amount paid',ready?amount(collected):'—'],['Balance due',ready?amount(billed-collected):'—']].map(([label,value])=>
          <article className="panel dashboard-card dashboard-metric" key={label}><span>{tr(label)}</span><strong>{value}</strong></article>)}
      </section>
      {ready&&billed>0&&<section className="panel dashboard-card stack">
        <h2>{tr("Customer payment split")}</h2>
        <div className="customer-payment-split" aria-hidden="true"><span style={{width:(100*collected/billed)+'%'}}/></div>
        <div className="row between wrap"><span>{tr("Amount paid")} · {amount(collected)}</span><span>{tr("Balance due")} · {amount(billed-collected)}</span></div>
      </section>}
      <section className="panel dashboard-card stack"><h2>{tr("Outstanding balances")}</h2>
        {ready&&outstanding.length>0?<ul className="dashboard-bars">{outstanding.map(row=><li key={row.id}>
          <div className="row between"><span>{row.name}</span><strong>{amount(balances.get(row.id)??0)}</strong></div>
          <div className="dashboard-bar" aria-hidden="true"><span style={{width:(100*(balances.get(row.id)??0)/top)+'%'}}/></div>
        </li>)}</ul>:<p className="quiet">{tr(ready?"No outstanding balances.":"Waiting for sales data…")}</p>}
      </section>
      <label>{tr("Search customers")}<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <div className="lines">{rows.filter(row=>row.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)).map(row=>
        <button className="list-button" key={row.id} onClick={()=>setSelected(row.id)}><strong>{row.name}</strong>{ready&&<span>{amount(balances.get(row.id)??0)}</span>}</button>)}</div>
    </>}
  </div>;
}
