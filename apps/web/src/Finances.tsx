import {useEffect,useState} from 'react';
import {collection,onSnapshot,runTransaction,serverTimestamp,type Timestamp} from 'firebase/firestore';
import {money,paidAmount,parseMoney,receiptVat,reportProfit,saleLines,sellsOnCredit,storeDoc,type Payment,type Sale} from '../../../packages/contracts/model';
import {db,Icon,refLabel,time,useTask,useWorkerNames,type Session} from '../../../packages/contracts/ui';
import {language,tr} from '../../../packages/contracts/language';
import {printPage} from '../../../packages/contracts/pdfDelivery';
import {collectedBy,PrintedRecap,RecapCards,recapSections,type RecapFigure} from './FinanceRecap';

type Bill={id:string;supplier:string;reference:string;store:string;total:number;paid:number;payment:string;due:string;createdAt:Timestamp};
type Outgoing={id:string;bill:string;amount:number;createdAt:Timestamp};
type Scope='sales'|'collections'|'receivables'|'overdue'|'payables';
const dateKey=(date:Date,timezone:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:timezone}).format(date);

// First and last day of the chosen period. Weeks run Monday to Sunday.
export function periodRange(mode:'day'|'week'|'month',day:string):[string,string]{
  const at=(offset:number)=>new Date(Date.parse(day+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
  if(mode==='month')return [day.slice(0,7)+'-01',new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7)),0)).toISOString().slice(0,10)];
  if(mode==='day')return [day,day];
  const monday=-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7);
  return [at(monday),at(monday+6)];
}

export function Finances({session,stores,online,onReceipt,onCustomer,defaultScope='receivables'}:{
  session:Session;stores:{id:string;name:string}[];online:boolean;onReceipt:(id:string)=>void;onCustomer:(id:string)=>void;defaultScope?:Scope;
}){
  const {bid,business,user}=session;
  const [sales,setSales]=useState<Sale[]>([]);
  const [payments,setPayments]=useState<Payment[]>([]);
  const [bills,setBills]=useState<Bill[]>([]);
  const [outgoing,setOutgoing]=useState<Outgoing[]>([]);
  const [store,setStore]=useState('');
  const today=dateKey(new Date(),business.timezone);
  const [mode,setMode]=useState<'day'|'week'|'month'|'all'>('month');
  const [day,setDay]=useState(today);
  const [cashier,setCashier]=useState('');
  const names=useWorkerNames(session);
  const [from,to]=mode==='all'?['',today]:periodRange(mode,day);
  const credit=sellsOnCredit(business);
  const [scope,setScope]=useState<Scope>(credit?defaultScope:'sales');
  const [oldest,setOldest]=useState(false);
  const [add,setAdd]=useState(false);
  const [billId,setBillId]=useState('');
  const [error,setError]=useState('');
  const [loaded,setLoaded]=useState(0);
  const task=useTask();
  const bill=bills.find(row=>row.id===billId);
  useEffect(()=>{
    const confirmed=new Set<string>();
    setLoaded(0);
    function watch<T>(name:string,set:(value:T[])=>void){
      return onSnapshot(collection(db,'businesses',bid,name),s=>{
        set(s.docs.filter(row=>!row.metadata.hasPendingWrites).map(row=>({id:row.id,...row.data()} as T)));
        confirmed.add(name);setLoaded(confirmed.size);
      },
        ()=>setError('Finance records could not be loaded.'));
    }
    const stops=[watch('sales',setSales),watch('payments',setPayments),watch('supplierBills',setBills),watch('supplierPayments',setOutgoing)];
    return ()=>stops.forEach(stop=>stop());
  },[bid]);
  const cutoff=to<today?to:today;
  const date=(stamp:Timestamp)=>dateKey(stamp.toDate(),business.timezone);
  const inPeriod=(stamp:Timestamp)=>mode==='all'||(date(stamp)>=from&&date(stamp)<=to);
  const inStore=(value?:string)=>!store||(value??'main')===store;
  const bySale=new Map(sales.map(row=>[row.id,row]));
  const byCashier=(actor:string)=>!cashier||actor===cashier;
  const posted=sales.filter(row=>inStore(row.store)&&inPeriod(row.createdAt)&&byCashier(row.actor));
  const asOfPayments=payments.filter(row=>date(row.createdAt)<=cutoff);
  const received=payments.filter(row=>inPeriod(row.createdAt)&&inStore(bySale.get(row.saleId??row.id)?.store)&&byCashier(collectedBy(row)));
  const days=(since:string)=>Math.floor((Date.parse(cutoff)-Date.parse(since))/86400000);
  const open=sales.filter(row=>inStore(row.store)&&date(row.createdAt)<=cutoff&&byCashier(row.actor))
    .map(sale=>({sale,due:sale.total-paidAmount(sale,asOfPayments),age:days(date(sale.createdAt))})).filter(row=>row.due>0);
  const suppliers=bills.filter(row=>inStore(row.store)&&date(row.createdAt)<=cutoff).map(row=>({...row,owing:row.total-outgoing.filter(p=>p.bill===row.id&&date(p.createdAt)<=cutoff).reduce((sum,p)=>sum+p.amount,0)}));
  const ranked=new Map<string,{id?:string;name:string;due:number;age:number;sale:string}>();
  for(const row of open){
    const sale=row.sale, key=sale.customerId??sale.id;
    const prior=ranked.get(key);
    ranked.set(key,{id:sale.customerId,name:sale.customer||sale.name,due:(prior?.due??0)+row.due,age:Math.max(prior?.age??0,row.age),sale:prior&&prior.age>row.age?prior.sale:sale.id});
  }
  const ranks=[...ranked.values()];
  const overdue=open.filter(row=>row.age>=10);
  const format=(value:number)=>money(value,business);
  const figures=new Intl.NumberFormat(undefined,{minimumFractionDigits:business.exponent,maximumFractionDigits:business.exponent});
  const metrics=([
    ['sales','Sales billed',posted.reduce((sum,row)=>sum+row.total,0)],
    ['collections','Payments collected',received.reduce((sum,row)=>sum+row.amount,0)],
    ['receivables','Customers who owe you',open.reduce((sum,row)=>sum+row.due,0)],
    ['overdue','Late customer payments',overdue.reduce((sum,row)=>sum+row.due,0)],
    ['payables','Supplier payables',suppliers.reduce((sum,row)=>sum+row.owing,0)]
  ] as [Scope,string,number][]).filter(([key])=>credit||!['receivables','overdue'].includes(key));
  const ready=loaded===4;
  const billed=metrics[0][2],collected=metrics[1][2];
  const [profit,setProfit]=useState<{key:string;amount:number|null;missingReceipts:number}>();
  const profitKey=mode==='all'||!ready?'':[from,to,store,cashier,posted.length,billed].join('|');
  useEffect(()=>{
    // Each recorded cost is its own read, so "all dates" skips the profit.
    if(!profitKey)return;
    let active=true;
    void reportProfit(db,bid,posted).then(result=>{if(active)setProfit({key:profitKey,...result});},()=>{if(active)setProfit({key:profitKey,amount:null,missingReceipts:0});});
    return ()=>{active=false;};
  },[bid,profitKey]);
  const known=profit?.key===profitKey?profit:undefined;
  const lines=posted.flatMap(saleLines);
  const billStore=new Map(bills.map(row=>[row.id,row.store]));
  const paidOut=outgoing.filter(row=>inPeriod(row.createdAt)&&inStore(billStore.get(row.bill))).reduce((sum,row)=>sum+row.amount,0);
  const stats:RecapFigure[]=[
    ['Receipts',String(posted.length)],
    ['Average receipt',posted.length?format(Math.round(billed/posted.length)):'—'],
    ['Items sold',String(lines.reduce((sum,line)=>sum+line.quantity,0))],
    ['Discounts given',format(lines.reduce((sum,line)=>sum+(line.discount??0),0))],
    ['TVA on sales',posted.some(sale=>receiptVat(sale))?format(posted.reduce((sum,sale)=>sum+(receiptVat(sale)?.vat??0),0)):'—'],
    ['Gross profit',typeof known?.amount==='number'?format(known.amount)+(known.missingReceipts?' *':''):'—'],
    // Supplier payments belong to the business, not to one cashier.
    ...(cashier?[]:[['Paid to suppliers',format(paidOut)],['Collected minus suppliers',format(collected-paidOut)]] as RecapFigure[]),
  ];
  const storeOf=(id='main')=>stores.find(row=>row.id===id)?.name??id;
  const nameOf=(id:string)=>names[id]??id;
  const hour=new Intl.DateTimeFormat('en-GB',{timeZone:business.timezone,hour:'2-digit',hourCycle:'h23'});
  const sections=recapSections({sales:posted,payments:received,bySale,nameOf,storeOf,
    bucket:sale=>mode==='day'?hour.format(sale.createdAt.toDate())+':00':date(sale.createdAt).slice(0,mode==='all'?7:10),
    timeline:mode==='day'?'Sales by hour':mode==='all'?'Sales by month':'Sales by day'});
  const workers=[...new Set([...Object.keys(names),...sales.map(row=>row.actor)])].sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));
  const week=(style:'short'|'long')=>new Intl.DateTimeFormat(language(),{day:'numeric',month:style,...(style==='long'?{year:'numeric'}:{}),timeZone:'UTC'})
    .formatRange(new Date(from+'T00:00:00Z'),new Date(to+'T00:00:00Z'));
  const periodLabel=mode==='all'?tr('All dates'):mode==='week'?week('long'):new Intl.DateTimeFormat(language(),mode==='month'?{month:'long',year:'numeric',timeZone:'UTC'}:{dateStyle:'full',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
  return <div className="module-page">
    {ready&&<PrintedRecap title={mode==='day'?'Daily recap':mode==='week'?'Weekly recap':mode==='month'?'Monthly recap':'Full recap'} period={periodLabel} business={business} sections={sections}
      scope={[store?storeOf(store):tr('All stores'),cashier&&nameOf(cashier)].filter(Boolean).join(' · ')}
      figures={[...metrics.filter(([key])=>key!=='payables'||!cashier).map(([,label,value]):RecapFigure=>[label,format(value)]),...stats]}/>}
    <div className="module-heading"><h1>{tr("Finances")}</h1><div className="module-actions"><button disabled={!ready||(mode!=='all'&&!known)} onClick={printPage}>{tr("Print recap")}</button><button className="primary" onClick={()=>{setAdd(!add);setBillId('');}}><Icon name="plus"/> {tr("Add supplier bill")}</button></div></div>
    {(task.message||error)&&<p className="error" role="alert">{tr(task.message||error)}</p>}
    <div className="panel module-filters"><label>{tr("Store")}<select value={store} onChange={e=>setStore(e.target.value)}><option value="">{tr("All stores")}</option>{stores.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
      <label>{tr("Cashier")}<select value={cashier} onChange={e=>setCashier(e.target.value)}><option value="">{tr("All cashiers")}</option>{workers.map(id=><option value={id} key={id}>{nameOf(id)}</option>)}</select></label>
      <div className="module-period">{tr("Period")}<div className="dashboard-quick-dates">{([['day','Daily'],['week','Weekly'],['month','Monthly'],['all','All dates']] as const).map(([key,label])=>
        <button type="button" key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>{tr(label)}</button>)}</div></div>
      {mode!=='all'&&<label>{mode==='week'?tr("Week")+' · '+week('short'):tr(mode==='day'?"Date":"Month")}<input type={mode==='month'?'month':'date'} value={mode==='month'?day.slice(0,7):day} max={mode==='month'?today.slice(0,7):today}
        onChange={e=>{if(e.target.value)setDay(mode!=='month'?e.target.value:today.startsWith(e.target.value)?today:e.target.value+'-01');}}/></label>}</div>
    {add&&<form className="panel module-card module-form" onSubmit={e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget),value=(key:string)=>String(data.get(key)??'').trim();
      const ref=storeDoc(db,bid,'supplierBills',crypto.randomUUID());
      void task.run(async()=>{
        const total=parseMoney(value('total'),business.exponent);
        if(!total||!value('supplier')||!value('reference'))throw Error('Enter a supplier, reference and positive amount.');
        await runTransaction(db,async t=>{
          t.set(ref,{actor:user.uid,supplier:value('supplier'),reference:value('reference'),store:value('store'),due:value('due'),total,paid:0,payment:'',createdAt:serverTimestamp()});
        });
        setAdd(false);setBillId(ref.id);setScope('payables');
      });
    }}><h2>{tr("Add supplier bill")}</h2>
      <div className="item-fields"><label>{tr("Supplier name")}<input name="supplier" required maxLength={120}/></label>
      <label>{tr("Reference")}<input name="reference" required maxLength={100}/></label>
      <label>{tr("Store")}<select name="store" defaultValue={store||'main'}>{stores.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
      <label>{tr("Amount")}<input name="total" inputMode="decimal" required/></label><label>{tr("Due date")}<input name="due" type="date" required/></label></div>
      <button className="primary" disabled={!online||task.busy}>{tr("Save bill")}</button>
    </form>}
    <section className="module-metrics finance-metrics">{metrics.map(([key,label,value])=><button key={key} className="panel module-metric"
      aria-pressed={scope===key} onClick={()=>{setScope(key);setBillId('');document.getElementById('finance-ledger')?.scrollIntoView({block:'nearest',behavior:'smooth'});}}>
      <span className="module-icon"><Icon name={{sales:'sales',collections:'finances',receivables:'customers',overdue:'history',payables:'quote'}[key]}/></span>
      <span>{tr(label)}</span><strong aria-label={loaded===4?format(value):undefined}>{loaded===4?figures.format(value/10**business.exponent):'—'} <small>{business.currency}</small></strong></button>)}</section>
    <details className="panel more-figures"><summary>{tr("More figures")}</summary><dl>{stats.map(([label,value])=><div key={label}><dt>{tr(label)}</dt><dd>{ready?value:'—'}</dd></div>)}</dl>
      {known&&known.missingReceipts>0&&<p className="quiet">* {known.missingReceipts} {tr(known.missingReceipts===1?'receipt missing costs':'receipts missing costs')}</p>}</details>
    <RecapCards sections={sections} business={business} ready={ready}/>
    <div className={credit?"module-columns even-cards":""}><section id="finance-ledger" className="panel module-card">
      <div className="module-card-heading"><Icon name="history"/><h2>{tr(metrics.find(row=>row[0]===scope)?.[1]??'')}</h2></div>
      <div className="lines scroll-list">
      {scope==='sales'&&posted.map(sale=><button key={sale.id} className="list-button" onClick={()=>onReceipt(sale.id)}><span>{sale.customer||sale.name} · {time(sale.createdAt,business)}</span><strong>{format(sale.total)}</strong></button>)}
      {scope==='collections'&&received.map(row=><button key={row.id} className="list-button" onClick={()=>onReceipt(row.saleId??row.id)}><span>{refLabel(row.id)} · {time(row.createdAt,business)}</span><strong>{format(row.amount)}</strong></button>)}
      {(scope==='receivables'||scope==='overdue')&&(scope==='overdue'?overdue:open).sort((a,b)=>b.age-a.age).map(({sale,due,age})=>
        <button key={sale.id} className="list-button" onClick={()=>onReceipt(sale.id)}><span>{sale.customer||sale.name} · {age} {tr("days")}</span><strong>{format(due)}</strong></button>)}
      {scope==='payables'&&suppliers.sort((a,b)=>a.due.localeCompare(b.due)).map(row=><button className="list-button" key={row.id} onClick={()=>setBillId(row.id)}>
        <span><strong>{row.supplier}</strong><br/><small>{row.reference} · {row.due}</small></span><strong>{format(row.owing)}</strong></button>)}
      {ready&&{sales:posted.length,collections:received.length,receivables:open.length,overdue:overdue.length,payables:suppliers.length}[scope]===0&&<p className="empty">{tr("No records in this period.")}</p>}
      </div>
      {bill&&scope==='payables'&&<div className="module-detail stack"><h3>{bill.supplier} · {bill.reference}</h3>
        <p>{tr("Balance due")} {format(bill.total-bill.paid)}</p>
        {outgoing.filter(row=>row.bill===bill.id).map(row=><p key={row.id}>{time(row.createdAt,business)} · {format(row.amount)}</p>)}
        {bill.paid<bill.total&&<form className="stack" onSubmit={e=>{
          e.preventDefault();
          const form=e.currentTarget;
          const value=String(new FormData(form).get('amount')??'');
          const id=crypto.randomUUID(),ref=storeDoc(db,bid,'supplierBills',bill.id);
          void task.run(async()=>{
            const amount=parseMoney(value,business.exponent);
            await runTransaction(db,async tx=>{
              const current=(await tx.get(ref)).data() as Bill|undefined;
              if(!current||amount<=0||current.paid+amount>current.total)throw Error('Enter an amount within the outstanding bill balance.');
              tx.set(storeDoc(db,bid,'supplierPayments',id),{actor:user.uid,bill:bill.id,amount,createdAt:serverTimestamp()});
              tx.update(ref,{paid:current.paid+amount,payment:id});
            });
            form.reset();
          });
        }}><label>{tr("Amount paid")}<input name="amount" inputMode="decimal" required/></label><button disabled={!online||task.busy}>{tr("Record supplier payment")}</button></form>}
      </div>}
    </section>
    {credit&&<section className="panel module-card"><div className="module-heading"><div className="module-card-heading"><Icon name="customers"/><h2>{tr('Balances by customer')}</h2></div>
      <div className="dashboard-quick-dates"><button type="button" aria-pressed={!oldest} onClick={()=>setOldest(false)}>{tr('Largest')}</button><button type="button" aria-pressed={oldest} onClick={()=>setOldest(true)}>{tr('Oldest')}</button></div></div>
      <div className="lines scroll-list">{ranks.sort((a,b)=>oldest?b.age-a.age:b.due-a.due).map(row=><button className="list-button" key={row.id??row.sale} onClick={()=>row.id?onCustomer(row.id):onReceipt(row.sale)}>
        <span>{row.name}<br/><small>{row.age} {tr("days")}</small></span><strong>{format(row.due)}</strong></button>)}
      {!ranks.length&&<p className="empty">{tr("No outstanding balances.")}</p>}</div>
    </section>}</div>
  </div>;
}
