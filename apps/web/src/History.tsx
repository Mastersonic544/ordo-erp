import {useEffect,useState} from 'react';
import {collection,getDoc,onSnapshot,orderBy,query,Timestamp,where} from 'firebase/firestore';
import {language,tr} from '../../../packages/contracts/language';
import {canDo,money,paymentLabel,saleLines,storeDoc,type Count,type Payment,type Product,type Sale} from '../../../packages/contracts/model';
import {type Quote} from '../../../packages/contracts/quotes';
import {type Activity} from '../../../packages/contracts/activity';
import {printPage} from '../../../packages/contracts/pdfDelivery';
import {cell,saveCsv} from './StockExport';
import {db,ownRecords,refLabel,time,useWorkerNames,type Session} from '../../../packages/contracts/ui';

const categories=['All','Inventory','Sales','Payments','Quotes','Administration'];
type Group='activity'|'sales'|'stockCounts'|'payments'|'quotes';
type Entry={key:string;actor:string;store?:string;category:string;title:string;detail:string;createdAt:Timestamp;receipt?:string};

export function History({session,stores,products,openReceipt}:{session:Session;stores:{id:string;name:string}[];products:Product[];openReceipt:(id:string)=>void}){
  const {bid,business,member}=session;
  const owner=member.role==='owner';
  // Rules keep the activity log and worker list to owners.
  const groups:Group[]=owner?['activity','sales','stockCounts','payments','quotes']:
    ['stockCounts',...(canDo(member,'sales')?['sales','payments'] as const:[]),...(canDo(member,'quotes')?['quotes'] as const:[])];
  const dateInStore=(date:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:business.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  const [from,setFrom]=useState(()=>dateInStore(new Date(Date.now()-6*86400000)));
  const [to,setTo]=useState(()=>dateInStore(new Date()));
  const [kind,setKind]=useState('All');
  const [store,setStore]=useState('');
  const workers=useWorkerNames(session);
  const [results,setResults]=useState<Partial<Record<Group,unknown[]>>>({});
  const [error,setError]=useState('');
  useEffect(()=>{
    setResults({});setError('');
    if(!from||!to||from>to)return;
    const earliest=Timestamp.fromMillis(Date.parse(from+'T00:00:00Z')-86400000);
    const latest=Timestamp.fromMillis(Date.parse(to+'T00:00:00Z')+172800000);
    const stops=groups.map(group=>onSnapshot(query(collection(db,'businesses',bid,group),...(group==='stockCounts'?[]:ownRecords(session)),where('createdAt','>=',earliest),where('createdAt','<',latest),orderBy('createdAt','desc')),snapshot=>{
      setResults(previous=>({...previous,[group]:snapshot.docs.map(row=>({id:row.id,...row.data()}))}));
    },()=>setError('History could not be loaded.')));
    return ()=>stops.forEach(stop=>stop());
  },[bid,from,to]);
  const format=(amount:number)=>money(amount,business);
  // Items removed by a stock reset leave their name behind.
  const [deleted,setDeleted]=useState<Record<string,string>>({});
  const missing=[...new Set(((results.stockCounts??[]) as Count[]).map(row=>row.product))].filter(id=>!products.some(product=>product.id===id)).join();
  useEffect(()=>{
    if(!missing)return;
    let active=true;
    void Promise.all(missing.split(',').map(async id=>[id,(await getDoc(storeDoc(db,bid,'deletedItems',id))).data()?.name] as const))
      .then(rows=>{if(active)setDeleted(Object.fromEntries(rows.filter(([,name])=>name)));},()=>{});
    return ()=>{active=false;};
  },[bid,missing]);
  const productName=(id:string)=>products.find(product=>product.id===id)?.name??deleted[id]??id;
  const sales=(results.sales??[]) as Sale[];
  const saleStores=new Map(sales.map(sale=>[sale.id,sale.store??'main']));
  const entries:Entry[]=[
    ...((results.activity??[]) as Activity[]).map(row=>({key:'a'+row.id,actor:row.actor,store:row.store,category:row.kind.startsWith('Item')||['Opening stock','Stock reset','Material received','Production completed'].includes(row.kind)?'Inventory':'Administration',
      title:tr(row.kind),detail:[row.label,row.change?(row.change>0?'+':'')+row.change:''].filter(Boolean).join(' · '),createdAt:row.createdAt})),
    ...sales.map(row=>({key:'s'+row.id,actor:row.actor,store:row.store??'main',category:'Sales',title:tr('Sale')+' '+refLabel(row.id),
      detail:saleLines(row).map(line=>line.name+' −'+line.quantity).join(' · ')+' · '+format(row.total),createdAt:row.createdAt,receipt:row.id})),
    ...((results.stockCounts??[]) as Count[]).map(row=>({key:'i'+row.id,actor:row.actor,store:row.store??'main',category:'Inventory',title:tr('Stock adjustment'),
      detail:productName(row.product)+' · '+row.prior+' → '+row.quantity+' · '+row.reason,createdAt:row.createdAt})),
    ...((results.payments??[]) as (Payment&{recordedBy?:string;store?:string})[]).map(row=>({key:'p'+row.id,actor:row.recordedBy??row.actor,
      store:row.store??saleStores.get(row.saleId??row.id),category:'Payments',title:tr('Payment')+' · '+paymentLabel(row),detail:format(row.amount),
      createdAt:row.createdAt,receipt:row.saleId??row.id})),
    ...((results.quotes??[]) as Quote[]).map(row=>({key:'q'+row.id,actor:row.actor,store:row.store,category:'Quotes',title:tr('Quote')+' '+refLabel(row.id),
      detail:row.customer+' · '+format(row.total),createdAt:row.createdAt})),
  ];
  const seen=entries.filter(row=>row.createdAt&&(store?row.store===store:owner||stores.some(location=>location.id===(row.store??'main')))&&(kind==='All'||row.category===kind))
    .filter(row=>{const day=dateInStore(row.createdAt.toDate());return day>=from&&day<=to;})
    .sort((left,right)=>right.createdAt.toMillis()-left.createdAt.toMillis());
  const storeName=(id?:string)=>stores.find(location=>location.id===id)?.name??'';
  const exportCsv=()=>saveCsv('ordo-history-'+from+'-'+to+'.csv','\uFEFF'+[['Date','Category','Activity','Details','Store','Worker'].map(tr),
    ...seen.map(row=>[time(row.createdAt,business),tr(row.category),row.title,row.detail,storeName(row.store),workers[row.actor]??row.actor])]
    .map(row=>row.map(cell).join(language()==='fr'?';':',')).join('\r\n')+'\r\n');
  return <div className="module-page history-page"><div className="module-heading"><h1>{tr("History")}</h1></div>
    <div className="panel module-filters"><label>{tr("From")}<input type="date" value={from} onChange={event=>setFrom(event.target.value)}/></label>
      <label>{tr("To")}<input type="date" value={to} min={from} onChange={event=>setTo(event.target.value)}/></label>
      <label>{tr("Activity")}<select value={kind} onChange={event=>setKind(event.target.value)}>{categories.map(value=><option value={value} key={value}>{tr(value)}</option>)}</select></label>
      <label>{tr("Store")}<select value={store} onChange={event=>setStore(event.target.value)}><option value="">{tr("All stores")}</option>{stores.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
      <div className="module-actions filter-actions"><button disabled={!seen.length} onClick={exportCsv}>{tr("Export CSV")}</button><button disabled={!seen.length} onClick={printPage}>{tr("Print or save PDF")}</button></div>
    </div>
    {error?<p className="error" role="alert">{tr(error)}</p>:<div className="panel dashboard-card lines">
      {seen.length?seen.map(row=><article className="head row between wrap" key={row.key}>
        <div><strong>{row.title}</strong><p>{row.detail}</p>
          <small>{[time(row.createdAt,business),storeName(row.store),workers[row.actor]??row.actor].filter(Boolean).join(' · ')}</small></div>
        {row.receipt&&<button onClick={()=>openReceipt(row.receipt!)}>{tr("Open receipt")}</button>}
      </article>):<p className="quiet">{tr(Object.keys(results).length===groups.length?"No activity in this view.":"Loading history…")}</p>}
    </div>}
  </div>;
}
