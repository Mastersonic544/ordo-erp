import {useEffect,useState} from 'react';
import {collection,onSnapshot,query,where} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {paidAmount,money,sellsOnCredit,type Payment,type Sale} from '../../../packages/contracts/model';
import {readCustomerDetails,saveCustomer,watchCustomers,type Customer,type CustomerDetails} from '../../../packages/contracts/customers';
import {db,Icon,ownRecords,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';
import {MonthlyDocuments} from './MonthlyDocuments';

export function Customers({session,stores,online,onReceipt,initialCustomer=''}:{session:Session;stores:{id:string;name:string}[];online:boolean;onReceipt:(id:string,customer:string)=>void;initialCustomer?:string}){
  const {bid,business}=session,credit=sellsOnCredit(business);
  const owner=session.member.role==='owner',home=session.member.store??'main';
  const [store,setStore]=useState(!owner?home:initialCustomer?'all':'main');
  const [directory,setDirectory]=useState<Customer[]>([]);
  const [sales,setSales]=useState<Sale[]>();
  const [payments,setPayments]=useState<Payment[]>();
  const [search,setSearch]=useState('');
  const [selected,setSelected]=useState(initialCustomer);
  const [period,setPeriod]=useState('');
  const [activityDay,setActivityDay]=useState('');
  const [editProfile,setEditProfile]=useState(false);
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
    const source=collection(db,'businesses',bid,'sales');
    const scoped=query(source,...ownRecords(session),...(store==='all'?[]:[where('store','==',store)]));
    const stopSales=onSnapshot(scoped,snapshot=>
      setSales(snapshot.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>({id:d.id,...d.data()} as Sale)).filter(sale=>!!sale.customerId)),failed);
    return stopSales;
  },[bid,store]);
  useEffect(()=>watchCustomers(db,bid,owner?'':home,setDirectory,()=>setError('Customer data could not be loaded.')),[bid]);
  useEffect(()=>onSnapshot(query(collection(db,'businesses',bid,'payments'),...ownRecords(session)),snapshot=>
    setPayments(snapshot.docs.map(d=>({id:d.id,...d.data()} as Payment))),()=>setError('Customer payments could not be loaded.')),[bid]);
  useEffect(()=>{
    setDetails(undefined);setSaved(false);
    if(!owner||!selected||selected==='new')return;
    let active=true;
    void readCustomerDetails(db,bid,selected).then(data=>{if(active)setDetails(data);},()=>{if(active)setError('Customer details could not be loaded.');});
    return ()=>{active=false;};
  },[bid,selected]);
  const amount=(value:number)=>money(value,business);
  const day=(sale:Sale)=>new Intl.DateTimeFormat('sv-SE',{timeZone:business.timezone}).format(sale.createdAt.toDate());
  const allTransactions=(sales??[]).map(sale=>({sale,paid:paidAmount(sale,payments??[])}));
  const transactions=allTransactions.filter(row=>(!period||day(row.sale).startsWith(period))&&(!activityDay||day(row.sale)===activityDay));
  const customerSales=allTransactions.filter(row=>row.sale.customerId===profile?.id);
  const chart=new Map<string,{count:number;sales:number;paid:number}>();
  for(const {sale,paid} of allTransactions.filter(row=>(!period||day(row.sale).startsWith(period))&&(!profile||row.sale.customerId===profile.id))){
    const key=day(sale),row=chart.get(key)??{count:0,sales:0,paid:0};
    chart.set(key,{count:row.count+1,sales:row.sales+sale.total,paid:row.paid+paid});
  }
  const billed=transactions.reduce((sum,row)=>sum+row.sale.total,0);
  const collected=transactions.reduce((sum,row)=>sum+row.paid,0);
  const balances=new Map<string,number>();
  for(const {sale,paid} of transactions)if(sale.customerId)balances.set(sale.customerId,(balances.get(sale.customerId)??0)+Math.max(0,sale.total-paid));
  const outstanding=rows.filter(row=>(balances.get(row.id)??0)>0).sort((a,b)=>(balances.get(b.id)??0)-(balances.get(a.id)??0)).slice(0,6);
  const top=balances.get(outstanding[0]?.id)??0;
  const ready=!!sales&&!!payments;
  const maxSales=Math.max(1,...Array.from(chart.values(),v=>v.sales));
  const historyChart=<section className="panel module-card">
    <div className="module-card-heading"><Icon name="history"/><h2>{tr("Buying frequency and sales")}</h2></div>
    {activityDay&&<button className="flat module-inline" onClick={()=>setActivityDay('')}>{tr("Clear day filter")}</button>}
    {!chart.size&&<p className="empty">{tr("No records in this period.")}</p>}
    <div className="module-bars scroll-list">{[...chart].sort(([a],[b])=>b.localeCompare(a)).slice(0,12).map(([date,row])=>
      <button className="list-button customer-chart-row" key={date} aria-pressed={activityDay===date} onClick={()=>setActivityDay(activityDay===date?'':date)}>
        <span className="row between"><span><strong>{date}</strong><br/><small>{row.count} {tr("Receipts")}</small></span><strong>{amount(row.sales)}</strong></span>
        <progress aria-label={tr("Sales total")} max={maxSales} value={row.sales}/>
      </button>)}</div>
  </section>;
  const makeMetric=(label:string,value:string,icon:string)=><article className="panel module-metric" key={label}>
    <span className="module-icon"><Icon name={icon}/></span><span>{tr(label)}</span><strong>{value}</strong></article>;
  const returnToDirectory=()=>{setSelected('');setActivityDay('');setEditProfile(false);task.clear();};
  return <div className="module-page">
    <div className="module-heading"><div>{profile&&<button className="flat module-inline" onClick={returnToDirectory}><Icon name="back"/> {tr("All customers")}</button>}
      <h1>{profile?profile.name:tr(selected==='new'?"Add customer":"Customers")}</h1></div>
      <div className="module-actions">{!selected&&<button className="primary" disabled={!online} onClick={()=>{if(store==='all')setStore('main');setSelected('new');}}><Icon name="plus"/> {tr("Add customer")}</button>}
      {profile&&owner&&<button onClick={()=>setEditProfile(!editProfile)} aria-expanded={editProfile}>{tr("Edit profile")}</button>}
      {selected==='new'&&<button onClick={returnToDirectory}>{tr("Cancel")}</button>}</div></div>
    {error&&<p className="error" role="alert">{tr(error)}</p>}
    <div className="panel module-filters"><label>{tr("Store")}<select value={store} onChange={e=>{setStore(e.target.value);setActivityDay('');}}>
      {owner&&selected!=='new'&&<option value="all">{tr("All stores")}</option>}{stores.map(location=><option value={location.id} key={location.id}>{location.name}</option>)}</select></label>
      {selected!=='new'&&<label>{tr("Month")}<input type="month" value={period} onChange={e=>{setPeriod(e.target.value);setActivityDay('');}}/></label>}</div>
    {(selected==='new'||editProfile)&&edit&&<>
      {(selected==='new'||details)?<form className="panel module-card module-form" key={selected} onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget);
        const text=(key:string)=>String(data.get(key)??'').trim();
        void task.run(async()=>{
          const updated=await saveCustomer(db,bid,profile?.store??store,text('name'),{phone:text('phone'),address:text('address'),notes:text('notes'),fiscalId:text('fiscalId')},profile,session.user.uid);
          if(!profile)setSelected(updated.id);
          else setDetails({phone:text('phone'),address:text('address'),notes:text('notes'),fiscalId:text('fiscalId')});
          setSaved(true);setEditProfile(false);
        });
      }}>
        <div className="module-card-heading"><Icon name="customers"/><h2>{tr("Customer profile")}</h2></div>
        <div className="item-fields">
        <label>{tr("Customer name")}<input name="name" defaultValue={profile?.name} maxLength={120} required/></label>
        <label>{tr("Phone")}<input name="phone" type="tel" defaultValue={details?.phone} maxLength={40}/></label>
        <label>{tr("Address")}<input name="address" defaultValue={details?.address} maxLength={300}/></label>
        <label>{tr("Matricule fiscal (MF)")}<input name="fiscalId" defaultValue={details?.fiscalId} maxLength={40}/></label>
        <label>{tr("Notes")}<textarea name="notes" defaultValue={details?.notes} maxLength={500}/></label></div>
        {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
        {saved&&<p className="ok" role="status">{tr("Customer saved.")}</p>}
        <button className="primary" disabled={!online||task.busy}>{tr("Save customer")}</button>
      </form>:<p role="status">{tr("Loading customer…")}</p>}
    </>}
    {profile&&<>
      <section className="module-metrics customer-metrics">
        {makeMetric('Customer sales',amount(customerSales.reduce((sum,row)=>sum+row.sale.total,0)),'sales')}
        {makeMetric('Amount paid',amount(customerSales.reduce((sum,row)=>sum+row.paid,0)),'finances')}
        {makeMetric('Balance due',amount(customerSales.reduce((sum,row)=>sum+row.sale.total-row.paid,0)),'quote')}
      </section>
      {details&&ready&&<MonthlyDocuments key={profile.id+store} session={session} customer={profile} details={details} store={store}
        sales={customerSales.map(row=>row.sale)} payments={payments??[]} online={online}/>}
      <div className={credit||profile?"module-columns even-cards":""}>{historyChart}<section className="panel module-card">
        <div className="module-card-heading"><Icon name="quote"/><h2>{tr("Customer receipts")}</h2></div>
        <div className="lines">{transactions.filter(row=>row.sale.customerId===profile.id).sort((a,b)=>b.sale.createdAt.toMillis()-a.sale.createdAt.toMillis()).map(({sale,paid})=>
          <button className="list-button" key={sale.id} onClick={()=>onReceipt(sale.id,profile.id)}><span>{refLabel(sale.id)} · {time(sale.createdAt,business)}</span>
            <strong>{paid<sale.total?tr("Balance due")+' '+amount(sale.total-paid):amount(sale.total)}</strong></button>)}
          {payments?.filter(row=>transactions.some(t=>t.sale.customerId===profile.id&&t.sale.id===(row.saleId??row.id)))
            .sort((a,b)=>b.createdAt.toMillis()-a.createdAt.toMillis()).map(row=><button className="list-button" key={row.id} onClick={()=>onReceipt(row.saleId??row.id,profile.id)}>
              <span>{tr("Payment")} · {time(row.createdAt,business)}</span><strong>{amount(row.amount)}</strong></button>)}</div>
      </section></div>
    </>}
    {!selected&&<>
      <section className="module-metrics" aria-label={tr("Key metrics")}>
        {makeMetric('Customers',String(rows.length),'customers')}{makeMetric('Customer sales',ready?amount(billed):'—','sales')}
        {makeMetric('Amount paid',ready?amount(collected):'—','finances')}{credit&&makeMetric('Balance due',ready?amount(billed-collected):'—','quote')}
      </section>
      <div className={credit||profile?"module-columns even-cards":""}>{historyChart}{credit&&<section className="panel module-card">
        <div className="module-card-heading"><Icon name="finances"/><h2>{tr("Outstanding balances")}</h2></div>
      {ready&&billed>0&&<>
        <div className="customer-payment-split" aria-hidden="true"><span style={{width:(100*collected/billed)+'%'}}/></div>
        <div className="row between wrap"><span>{tr("Amount paid")} · {amount(collected)}</span><span>{tr("Balance due")} · {amount(billed-collected)}</span></div>
      </>}
        {ready&&outstanding.length>0?<ul className="dashboard-bars scroll-list">{outstanding.map(row=><li key={row.id}>
          <button type="button" className="list-button" onClick={()=>setSelected(row.id)}><span>{row.name}</span><strong>{amount(balances.get(row.id)??0)}</strong></button>
          <div className="dashboard-bar" aria-hidden="true"><span style={{width:(100*(balances.get(row.id)??0)/top)+'%'}}/></div>
        </li>)}</ul>:<p className="quiet">{tr(ready?"No outstanding balances.":"Waiting for sales data…")}</p>}
      </section>}</div>
      <section className="panel module-card"><div className="module-card-heading"><Icon name="customers"/><h2>{tr("Customer directory")}</h2></div>
      <label>{tr("Search customers")}<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <div className="lines">{rows.filter(row=>row.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)).map(row=>
        <button className="list-button" key={row.id} onClick={()=>{setSelected(row.id);setActivityDay('');window.scrollTo(0,0);}}><strong>{row.name}</strong>{ready&&credit&&<span>{amount(balances.get(row.id)??0)}</span>}</button>)}</div></section>
    </>}
  </div>;
}
