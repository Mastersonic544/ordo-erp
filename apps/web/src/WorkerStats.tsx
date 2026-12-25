import {useEffect,useState} from 'react';
import {collection,onSnapshot,orderBy,query,Timestamp,where} from 'firebase/firestore';
import {language,tr} from '../../../packages/contracts/language';
import {money,type Membership,type Sale} from '../../../packages/contracts/model';
import {clockRef,clockTotals,hoursLabel,readClock,type Punch,type PunchKind} from '../../../packages/contracts/clock';
import {db,Icon,type Session} from '../../../packages/contracts/ui';
import {cell,saveCsv} from './StockExport';

type Worker=Membership&{id:string;email?:string};
const spans=[['Today',1],['7 days',7],['30 days',30]] as const;

export function WorkerStats({session,workers,onOpen}:{session:Session;workers:Worker[];onOpen?:(id:string)=>void}){
  const {bid,business}=session;
  const [days,setDays]=useState<number>(7),[now,setNow]=useState(Date.now());
  const [clocks,setClocks]=useState<Record<string,{kind:PunchKind;at:number}[]>>({});
  const [sales,setSales]=useState<Sale[]>();
  const [error,setError]=useState('');
  const day=(at:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:business.timezone}).format(at);
  // Local midnight of the first day: step back hour by hour until the date changes.
  const first=(()=>{const wanted=day(now-(days-1)*86400000);let at=now-(days-1)*86400000;at-=at%900000;while(day(at-900000)===wanted)at-=900000;return at;})();
  const ids=workers.map(row=>row.id).join();
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return ()=>clearInterval(timer);},[]);
  useEffect(()=>{
    setClocks({});setError('');
    // A night shift can start the day before.
    const since=Timestamp.fromMillis(first-86400000);
    const stops=ids.split(',').filter(Boolean).map(id=>onSnapshot(query(clockRef(db,bid,id),where('createdAt','>=',since),orderBy('createdAt')),snapshot=>
      setClocks(old=>({...old,[id]:snapshot.docs.map(row=>row.data({serverTimestamps:'estimate'}) as Punch).map(row=>({kind:row.kind,at:row.createdAt.toMillis()}))})),()=>setError('Working hours could not be loaded.')));
    return ()=>stops.forEach(stop=>stop());
  },[bid,ids,first]);
  useEffect(()=>{
    setSales(undefined);
    return onSnapshot(query(collection(db,'businesses',bid,'sales'),where('createdAt','>=',Timestamp.fromMillis(first)),orderBy('createdAt','desc')),snapshot=>
      setSales(snapshot.docs.filter(row=>!row.metadata.hasPendingWrites).map(row=>({id:row.id,...row.data()} as Sale))),()=>setError('Working hours could not be loaded.'));
  },[bid,first]);
  const rows=workers.filter(row=>row.active).map(worker=>{
    const clock=readClock(clocks[worker.id]??[],now),totals=clockTotals(clock.spans,first,now);
    const own=(sales??[]).filter(sale=>sale.actor===worker.id),billed=own.reduce((sum,sale)=>sum+sale.total,0);
    return {worker,clock,totals,receipts:own.length,billed,hourly:totals.work>=900000?Math.round(billed/(totals.work/3600000)):undefined};
  }).sort((a,b)=>b.totals.work-a.totals.work||b.billed-a.billed);
  const nameOf=(row:Worker)=>row.name||row.email||row.id;
  const topHours=Math.max(1,...rows.map(row=>row.totals.work)),topSales=Math.max(1,...rows.map(row=>row.billed));
  const exportHours=()=>saveCsv('ordo-hours-'+day(first)+'-'+day(now)+'.csv','\uFEFF'+[['Worker','Hours worked','Breaks','Break time','Receipts','Sales total'].map(tr),
    ...rows.map(row=>[nameOf(row.worker),hoursLabel(row.totals.work),row.totals.breaks,hoursLabel(row.totals.rest),row.receipts,(row.billed/10**business.exponent).toFixed(business.exponent)])]
    .map(row=>row.map(cell).join(language()==='fr'?';':',')).join('\r\n')+'\r\n');
  return <section className="panel module-card"><div className="module-heading"><div className="module-card-heading"><Icon name="history"/><h2>{tr('Hours and productivity')}</h2></div>
    <div className="module-actions"><div className="dashboard-quick-dates">{spans.map(([label,length])=><button type="button" key={length} aria-pressed={days===length} onClick={()=>setDays(length)}>{tr(label)}</button>)}</div>
      <button type="button" disabled={!rows.length} onClick={exportHours}>{tr('Export CSV')}</button></div></div>
    {error&&<p className="error" role="alert">{tr(error)}</p>}
    <div className="card-grid worker-cards">{rows.map(({worker,clock,totals,receipts,billed,hourly})=><button type="button" className="worker-card" key={worker.id} onClick={()=>onOpen?.(worker.id)}>
      <span className="row between"><strong>{nameOf(worker)}</strong><span className={'led led-'+(clock.state==='working'?'green':clock.state==='break'?'yellow':'grey')}>{tr(clock.state==='working'?'Working':clock.state==='break'?'On a break':'Off')}</span></span>
      <span className="worker-bar"><span>{tr('Hours worked')}</span><strong>{hoursLabel(totals.work)}</strong><i style={{width:100*totals.work/topHours+'%'}}/></span>
      <span className="worker-bar worker-bar-sales"><span>{tr('Sales total')}</span><strong>{sales?money(billed,business):'—'}</strong><i style={{width:100*billed/topSales+'%'}}/></span>
      <small>{receipts} {tr('Receipts').toLowerCase()} · {hourly===undefined?'—':money(hourly,business)} {tr('per hour')}</small>
      <small>{totals.breaks?totals.breaks+' '+tr(totals.breaks===1?'break':'breaks')+' · '+hoursLabel(totals.rest):tr('No break taken')}{clock.missed&&<span className="warn"> · {tr('Forgot to clock out')}</span>}</small>
    </button>)}</div>
    {!rows.length&&<p className="empty">{tr('No workers yet.')}</p>}
  </section>;
}
