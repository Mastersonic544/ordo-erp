import { language,setLanguage,subscribeLanguage,tr } from '../../../packages/contracts/language';
import { useEffect,useRef,useState,useSyncExternalStore } from 'react';
import { collection,getDocFromServer,onSnapshot,query,runTransaction,where,Timestamp } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { collectCash,countStock,money,paidAmount,parseUnitCost,reportProfit,saleLines,storeDoc,type Product,type Stock,type Sale,type Payment } from '../../../packages/contracts/model';
import { auth,db,Icon,Logo,Connectivity,SignIn,SessionWait,time,refLabel,useAuth,useFeed,useSession,useTask,type Session } from '../../../packages/contracts/ui';
import '../../../packages/design-tokens/base.css';
import './mobile.css';
import { Manage } from './Manage';
import { Dashboard } from './Dashboard';
import { Accounting } from './Accounting';
import { BusinessSettings } from './BusinessSettings';
import { Customers } from './Customers';
import { Receipt,Register } from '../../desktop/src/Register';
import { Quotes } from '../../desktop/src/Quotes';
const navs=[['home','Overview'],['sales','Sales'],['stock','Stock'],['stores','Stores'],['more','Settings']];
const currentRoute=()=>{const route=location.hash.slice(2);return !route?'home':route==='checkout'?'sales':route==='manage'?'stores':route;};
const go=(route:string)=>{location.hash='/'+route;};
const typeFor=(r:string)=>r.split('/')[0];
export function Workspace(){
  const locale=useSyncExternalStore(subscribeLanguage,language);
  useEffect(()=>{document.documentElement.lang=locale;},[locale]);
  const user=useAuth();
  const [bid,setBid]=useState('atlas');
  const {session,error}=useSession(user,bid,false);
  if(user===undefined)return <SessionWait error=""/>;
  if(!user)return <SignIn kind={tr("Gift shop workspace")} onTenant={setBid}/>;
  if(!session)return <SessionWait error={error}/>;
  if(session.member.role==='cashier')return <Register key={user.uid+':'+bid+':'+session.member.register+':'+(session.member.store??'main')} session={session}/>;
  return <Owner key={user.uid+':'+bid} session={session}/>;
}
function Owner({session}:{session:Session}){
  const {business:b,bid,user}=session;
  const navigation=[...navs.slice(0,3),['customers','Customers'],['quotes','Quotes'],...navs.slice(3)];
  const {feed,online,loading,error}=useFeed(session);
  const [route,setRoute]=useState(currentRoute);
  const [receiptBack,setReceiptBack]=useState('home');
  const [screen,id]=route.split('/');
  const [seen,setSeen]=useState<Set<string>>(()=>new Set());
  const [tab,setTab]=useState('All');
  const [search,setSearch]=useState('');
  const [inventoryState,setInventoryState]=useState('active');
  const [storeId,setStoreId]=useState('main');
  const [registerStore,setRegisterStore]=useState('main');
  const [storeStocks,setStoreStocks]=useState<{store:string;rows:Stock[]}>();
  const [stockError,setStockError]=useState('');
  const locations=[{id:'main',name:b.storeName},...feed.stores];
  const selectedStore=screen==='stores'&&id?locations.find(store=>store.id===id):undefined;
  const dashboardStoreId=selectedStore?.id;
  const showDashboard=route==='home'||!!selectedStore;
  const inventoryStore=dashboardStoreId??storeId;
  const watchInventory=showDashboard||screen==='stock';
  useEffect(()=>{
    setStockError('');
    if(inventoryStore==='main'||!watchInventory)return;
    return onSnapshot(collection(db,'businesses',bid,'stores',inventoryStore,'stocks'),snapshot=>{
      setStoreStocks({store:inventoryStore,rows:snapshot.docs.map(d=>({id:d.id,...d.data()} as Stock))});
    },()=>setStockError('Store stock could not be loaded.'));
  },[bid,inventoryStore,watchInventory]);
  const stockLocationReady=storeId==='main'||storeStocks?.store===storeId;
  const inventory=storeId==='main'?feed.stocks:stockLocationReady?storeStocks?.rows??[]:[];
  const selectStore=(e:React.ChangeEvent<HTMLSelectElement>)=>setStoreId(e.target.value);
  const [mute,setMute]=useState(false);
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{
    const change=()=>{setRoute(currentRoute());window.scrollTo(0,0);};
    const ticker=setInterval(()=>setNow(Date.now()),1000);
    window.addEventListener('hashchange',change);
    return ()=>{clearInterval(ticker);window.removeEventListener('hashchange',change);};
  },[]);
  const [directSale,setDirectSale]=useState<Sale>();
  const [directPayments,setDirectPayments]=useState<Record<string,Payment>>({});
  const receiptTask=useTask();
  useEffect(()=>{
    setDirectSale(undefined);setDirectPayments({});
    if(screen!=='sale'||!id)return;
    const unsubscribe=onSnapshot(storeDoc(db,bid,'sales',id),snapshot=>{
      if(snapshot.exists())setDirectSale({id,...snapshot.data()} as Sale);
    },()=>{});
    const pay=[id,id+'_balance'].map(payment=>onSnapshot(storeDoc(db,bid,'payments',payment),snapshot=>{
      if(snapshot.exists())setDirectPayments(old=>({...old,[snapshot.id]:{id:snapshot.id,...snapshot.data()} as Payment}));
    },()=>{}));
    return ()=>{unsubscribe();pay.forEach(stop=>stop());};
  },[screen,id,bid]);
  const paymentFeed=Object.values({...Object.fromEntries(feed.payments.map(p=>[p.id,p])),...directPayments});
  const received=(s:Sale)=>paidAmount(s,paymentFeed);
  const dashboardStocks=!dashboardStoreId||dashboardStoreId==='main'?feed.stocks:storeStocks?.store===dashboardStoreId?storeStocks.rows:[];
  const low=feed.products.filter(p=>{const s=dashboardStocks.find(row=>row.id===p.id);return p.active&&s&&s.quantity<=s.threshold;});
  const [dailySales,setDailySales]=useState<{period:string; rows:Sale[]}>();
  const [dailyPayments,setDailyPayments]=useState<{period:string; rows:Payment[]}>();
  const [reportDate,setReportDate]=useState('');
  const [monthly,setMonthly]=useState(false);
  const dateKey=(d:Date)=>{
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:b.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
    return ['year','month','day'].map(field=>parts.find(p=>p.type===field)?.value).join('-');
  };
  const today=dateKey(new Date(now));
  const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86_400_000).toISOString().slice(0,10);
  const selectedDate=reportDate||today;
  const period=monthly?selectedDate.slice(0,7):selectedDate;
  const withinPeriod=(date:Date)=>dateKey(date).slice(0,period.length)===period;
  useEffect(()=>{
    setDailySales(undefined);
    setDailyPayments(undefined);
    const midnight=Date.parse(period+(monthly?'-01':'')+'T00:00:00Z');
    const end=new Date(midnight);
    if(monthly)end.setUTCMonth(end.getUTCMonth()+1);
    else end.setUTCDate(end.getUTCDate()+1);
    if(!Number.isFinite(midnight))return;
    // Cover all business time zones before filtering by the exact local date.
    const dayMs=24*60*60*1000;
    const first=Timestamp.fromMillis(midnight-dayMs),last=Timestamp.fromMillis(end.getTime()+dayMs);
    const salesQuery=query(collection(db,'businesses',bid,'sales'),where('createdAt','>=',first),where('createdAt','<',last));
    const paymentsQuery=query(collection(db,'businesses',bid,'payments'),where('createdAt','>=',first),where('createdAt','<',last));
    const stopSales=onSnapshot(salesQuery,{includeMetadataChanges:true},snapshot=>{
      if(!snapshot.metadata.fromCache)setDailySales({period,rows:snapshot.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>({...d.data(),id:d.id} as Sale))});
    },()=>setDailySales(undefined));
    const stopPayments=onSnapshot(paymentsQuery,{includeMetadataChanges:true},snapshot=>{
      if(!snapshot.metadata.fromCache)setDailyPayments({period,rows:snapshot.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>({...d.data(),id:d.id} as Payment))});
    },()=>setDailyPayments(undefined));
    return ()=>{stopSales();stopPayments();};
  },[bid,period,monthly]);
  const daily=dailySales?.period===period?dailySales.rows.filter(s=>withinPeriod(s.createdAt.toDate())):undefined;
  const scopedDaily=dashboardStoreId?daily?.filter(s=>(s.store??'main')===dashboardStoreId):daily;
  const reportKey=period+'/'+(dashboardStoreId??'all');
  const [profit,setProfit]=useState<{key:string; amount:number|null; missingReceipts:number}>();
  const [scopedCash,setScopedCash]=useState<{key:string;amount:number}>();
  useEffect(()=>{
    if(dailySales?.period!==period||!showDashboard)return;
    let active=true;
    void reportProfit(db,bid,scopedDaily??[]).then(result=>{if(active)setProfit({key:reportKey,...result});},
      ()=>{if(active)setProfit({key:reportKey,amount:null,missingReceipts:0});});
    return ()=>{active=false;};
  },[dailySales,reportKey,showDashboard,bid,b.timezone]);
  const collected=dailyPayments?.period===period?dailyPayments.rows.filter(payment=>withinPeriod(payment.createdAt.toDate())).reduce((sum,payment)=>sum+payment.amount,0):undefined;
  useEffect(()=>{
    if(!dashboardStoreId||dailyPayments?.period!==period||dailySales?.period!==period)return;
    let active=true;
    const storeByReceipt=new Map(dailySales.rows.map(sale=>[sale.id,sale.store??'main']));
    const payments=dailyPayments.rows.filter(payment=>withinPeriod(payment.createdAt.toDate()));
    void Promise.all(payments.map(async payment=>{
      const receiptId=payment.saleId??payment.id;
      const known=storeByReceipt.get(receiptId);
      const sale=known?undefined:await getDocFromServer(storeDoc(db,bid,'sales',receiptId));
      const store=known??(sale?.exists()?sale.data().store??'main':undefined);
      return store===dashboardStoreId?payment.amount:0;
    })).then(amounts=>{if(active)setScopedCash({key:reportKey,amount:amounts.reduce((sum,amount)=>sum+amount,0)});},
      ()=>{if(active)setScopedCash(undefined);});
    return ()=>{active=false;};
  },[dailyPayments,dailySales,bid,reportKey,b.timezone]);
  const storeName=(id?:string)=>feed.stores.find(store=>store.id===id)?.name??b.storeName;
  const events=[
    ...feed.sales.flatMap(s=>[
      ...(!mute?[{id:'s'+s.id,title:'Sale '+refLabel(s.id),sub:s.name,kind:'Sales',when:s.createdAt,target:'sale/'+s.id}]:[]),
      ...saleLines(s).filter(line=>line.low).map(line=>({id:'l'+s.id+line.product,title:'Low stock',sub:line.name+' · '+storeName(s.store),kind:'Stock',when:s.createdAt,target:'stock/'+line.product,store:s.store??'main'}))
    ]),
    ...feed.stockCounts.filter(c=>c.low).map(c=>({id:'c'+c.id,title:'Low stock after count',sub:feed.products.find(p=>p.id===c.product)?.name??c.product,kind:'Stock',when:c.createdAt,target:'stock/'+c.product,store:c.store??'main'})),
  ].sort((a,b)=>b.when.toMillis()-a.when.toMillis());
  const item=feed.products.find(x=>x.id===id);
  const receipt=feed.sales.find(x=>x.id===id)??daily?.find(x=>x.id===id)??(directSale?.id===id?directSale:undefined);
  useStockAlerts(events.filter(e=>e.kind==='Stock'),online,session);
  const openEvent=(e:typeof events[number])=>{setSeen(old=>new Set([...old,e.id]));if('store' in e&&typeof e.store==='string')setStoreId(e.store);setReceiptBack(route);go(e.target);};
  const listing=(list:Product[],stocks=feed.stocks)=>list.length?<div className="lines stock-picker">{[...list].sort((a,b)=>a.name.localeCompare(b.name)).map(p=>{
    const s=stocks.find(stock=>stock.id===p.id);
    return <button key={p.id} className="list-button" onClick={()=>{if(showDashboard)setStoreId(dashboardStoreId??'main');go('stock/'+p.id);}}><span><strong>{p.name}</strong><br/><small>{[p.category,p.barcode].filter(Boolean).join(' · ')}</small></span>
      <span className={'end '+(s&&s.quantity<=s.threshold?'warn':'')}><strong>{s?s.quantity+' '+tr('On hand').toLowerCase():'—'}</strong><br/><small>{tr(!p.active?'Archived':!s?'No stock record':s.quantity===0?'Out':s.quantity<=s.threshold?'Low stock':'In stock')}</small></span></button>;
  })}</div>:<p className="empty">{tr("No products to show.")}</p>;
  const sales=(list:Sale[])=>list.length?<div className="lines">{list.map(s=><button key={s.id} className="list-button" onClick={()=>{setReceiptBack(route);go('sale/'+s.id);}}><span><strong>{s.name}</strong><br/><small>{refLabel(s.id)} · {tr(received(s)>=s.total?"Paid":received(s)>0?"Partially paid":"Unpaid")}</small></span><strong>{money(s.total,b)}</strong></button>)}</div>:<p className="empty">{tr("No sales to show.")}</p>;
  return <div className="phone owner-workspace"><header className="row between"><div><Logo/><div className="quiet">{b.name} · {b.storeName}</div></div><div className="row">
    <Connectivity online={online} loading={loading}/><button className="icon-only" aria-label={'Inbox, '+events.filter(e=>!seen.has(e.id)).length+' unread'} onClick={()=>go('inbox')}><Icon name="inbox"/>{events.filter(e=>!seen.has(e.id)).length||''}</button>
  </div></header><main>
    {error&&<p role="alert" className="error">{error}</p>}
    {!online&&!loading&&<p className="quiet" role="status">{tr("Showing last available data. Changes require a connection.")}</p>}
    {id&&<button className="flat row" onClick={()=>go(screen==='sale'?receiptBack:screen==='edit'?'stock/'+id:screen==='staff'?'stores':screen)}><Icon name="back"/> {tr("Back")}</button>}
    {route==='sales'&&<div className="stack">
      <label className="store-picker">{tr("Selling at")}<select value={registerStore} onChange={e=>setRegisterStore(e.target.value)}>{locations.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <Register embedded key={registerStore} session={{...session,member:{...session.member,store:registerStore}}}/>
    </div>}
    {showDashboard&&<Dashboard business={b} stores={locations} selectedStore={selectedStore} sales={scopedDaily}
      collected={dashboardStoreId?scopedCash?.key===reportKey?scopedCash.amount:undefined:collected}
      profit={profit?.key===reportKey?profit:undefined} date={selectedDate} today={today} yesterday={yesterday} onDate={setReportDate} monthly={monthly} onMonthly={setMonthly}
      stock={stockError?<p role="alert">{tr(stockError)}</p>:listing(low.slice(0,5),dashboardStocks)}
      recent={sales([...(scopedDaily??[])].sort((a,b)=>b.createdAt.toMillis()-a.createdAt.toMillis()).slice(0,8))} alerts={<StockAlertSettings askOnly/>}/>}
    {screen==='stock'&&id!=='new'&&<label className="store-picker">{tr("Stock at")}<select value={storeId} onChange={selectStore}>{locations.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
    {screen==='stock'&&stockError&&<p className="error" role="alert">{stockError}</p>}
    {route==='stock'&&<div className="stack"><div className="row between"><h1>{tr("Stock")}</h1><button className="primary" onClick={()=>go('stock/new')}>{tr("Add item")}</button></div>
      <div className="form-fields"><label>{tr("Search by name or barcode")}<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label>{tr("Availability")}<select value={inventoryState} onChange={e=>setInventoryState(e.target.value)}>
        <option value="active">{tr("Active items")}</option><option value="archived">{tr("Archived items")}</option><option value="low">{tr("Low or out of stock")}</option><option value="all">{tr("All items")}</option>
      </select></label></div><Scanner onFound={setSearch}/>
      {stockLocationReady?listing(feed.products.filter(p=>{
        const stock=inventory.find(s=>s.id===p.id);
        const visible=inventoryState==='all'||(inventoryState==='archived'? !p.active : p.active);
        return visible&&(inventoryState!=='low'||!stock||stock.quantity<=stock.threshold)&&
          [p.name,p.sku,p.barcode].some(v=>v.toLowerCase().includes(search.toLowerCase().trim()));
      }),inventory):<p role="status">{tr("Loading store stock…")}</p>}</div>}
    {screen==='stock'&&id&&item&&stockLocationReady&&<div className="stack">
      <button className="flat edit-item" onClick={()=>go('edit/'+id)}>{tr("Edit item")}</button>
      <StockItem key={storeId+':'+id} item={item} stock={inventory.find(stock=>stock.id===id)} store={storeId}
        session={session} online={online&&!stockError} recent={feed.stockCounts.filter(x=>x.product===id&&(x.store??'main')===storeId)}/>
    </div>}
    {screen==='edit'&&item&&<Manage key={item.id} session={session} stores={feed.stores} products={feed.products} mode="item" item={item} online={online}/>}
    {route==='stock/new'&&<Manage session={session} stores={feed.stores} products={feed.products} mode="item" initialStore={storeId} online={online}/>}
    {(route==='stores'||screen==='staff')&&<Manage key={route} session={session} stores={feed.stores} products={feed.products} mode="manage" staffId={screen==='staff'?id:undefined}
      onStore={store=>go('stores/'+store)} onStaff={cashier=>go('staff/'+cashier)} online={online}/>}
    {route==='accounting'&&<Accounting business={b} sales={daily} date={selectedDate} today={today}
      monthly={monthly} onDate={setReportDate} onMonthly={setMonthly}/>}
    {route==='customers'&&<Customers session={session} stores={locations} online={online} onReceipt={sale=>{setReceiptBack('customers');go('sale/'+sale);}}/>}
    {route==='quotes'&&<Quotes session={session}/>}
    {screen==='sale'&&id&&receipt&&<div className="panel overview-card stack">
      <Receipt sale={receipt} amountPaid={received(receipt)} session={session} storeName={storeName(receipt.store)}/>
      {receiptTask.message&&<p className="error" role="alert">{tr(receiptTask.message)}</p>}
      <div className="row wrap">
        <button onClick={()=>window.print()}>{tr("Print receipt")}</button>
        {received(receipt)<receipt.total&&<button className="primary" disabled={!online||receiptTask.busy} onClick={()=>{
          if(window.confirm(tr("Record cash payment")+' '+money(receipt.total-received(receipt),b)+'?'))
            void receiptTask.run(()=>collectCash(db,bid,receipt,user.uid));
        }}>{tr("Record remaining balance")}</button>}
      </div>
      <div className="receipt"><Receipt sale={receipt} amountPaid={received(receipt)} session={session} storeName={storeName(receipt.store)}/></div>
    </div>}
    {route==='inbox'&&<div className="stack"><h1>{tr("Inbox")}</h1><p className="quiet">{tr("Updates while ORDO is open.")}</p><div className="filters">{['All','Stock','Sales'].map(t=><button key={t} className={t===tab?'selected':''} aria-pressed={t===tab} onClick={()=>setTab(t)}>{tr(t)}</button>)}</div>
      <div className="lines">{events.filter(e=>tab==='All'||tab===e.kind).map(e=><button key={e.id} className="list-button" onClick={()=>openEvent(e)}><span><strong>{tr(e.title)}</strong><br/><small>{e.sub}</small></span><span className="end event-time">{time(e.when,b)}{!seen.has(e.id)&&<><br/><span className="ok">{tr("Unread")}</span></>}</span></button>)}</div>
      {!events.some(e=>tab==='All'||tab===e.kind)&&<p className="empty">{tr("No activity in this view.")}</p>}</div>}
    {route==='more'&&<div className="stack"><h1>{tr("Settings")}</h1>
      <label>{tr("Language")}<select value={language()} onChange={e=>setLanguage(e.target.value==='fr'?'fr':'en')}>
        <option value="en">English</option><option value="fr">Français</option>
      </select></label><BusinessSettings session={session} online={online}/><section className="section"><h2>{tr("Business")}</h2><dl className="detail"><dt>{tr("Store")}</dt><dd>{b.storeName}</dd><dt>{tr("Currency")}</dt><dd>{b.currency}</dd><dt>{tr("Timezone")}</dt><dd>{b.timezone}</dd><dt>{tr("Role")}</dt><dd>{tr("Owner")}</dd><dt>{tr("Account")}</dt><dd>{user.email}</dd></dl></section>
      <section className="section"><h2>{tr("Notifications")}</h2><button aria-pressed={mute} onClick={()=>setMute(!mute)}>{mute?tr("Show sales in inbox"):tr("Mute sales in inbox")}</button><p className="quiet">{tr("Stock alerts remain visible.")}</p></section>
      <button onClick={()=>go('accounting')}>{tr("Sales accounting")}</button><StockAlertSettings/><button onClick={()=>{go('home');void signOut(auth);}}>{tr("Sign out")}</button></div>}
    {id&&!item&&!receipt&&!selectedStore&&screen!=='staff'&&route!=='stock/new'&&<p className="empty">{loading?'Loading details…':'This record is outside the current activity window or unavailable.'}</p>}
  </main><nav aria-label={tr("Workspace")} className="advanced-navigation">{navigation.map(([key,label])=><button key={key} aria-current={(typeFor(route)===key||(key==='stock'&&screen==='edit')||(key==='more'&&screen==='accounting')||(key==='stores'&&screen==='staff'))?'page':undefined} onClick={()=>go(key)}><Icon name={key==='quotes'?'quote':key}/>{tr(label)}</button>)}</nav></div>;
}
function StockItem({item,stock,store,session,online,recent}:{item:Product;stock?:Stock;store:string;session:Session;online:boolean;recent:ReturnType<typeof useFeed>['feed']['stockCounts']}){
  const [base,setBase]=useState<Stock>(),[quantity,setQuantity]=useState(''),[threshold,setThreshold]=useState(''),[reason,setReason]=useState(''),[notice,setNotice]=useState('');
  const [costInput,setCostInput]=useState('');
  const [currentCost,setCurrentCost]=useState<{id:string;value:number}>();
  const costRef=stock?.costRef;
  useEffect(()=>{
    if(!costRef)return;
    return onSnapshot(storeDoc(db,session.bid,'stockCosts',costRef),snapshot=>{
      const value=snapshot.data()?.unitCost;
      if(typeof value==='number')setCurrentCost({id:costRef,value});
    },()=>setCurrentCost(undefined));
  },[session.bid,costRef]);
  const unitCost=currentCost&&currentCost.id===costRef?currentCost.value:undefined;
  const movement=useRef('');
  const task=useTask();
  const stale=base&&base.version!==(stock?.version??0);
  const changed=base&&(Number(quantity)!==base.quantity||Number(threshold)!==base.threshold||costInput.trim()!==''||base.version===0);
  async function toggleArchive(){
    const product=storeDoc(db,session.bid,'products',item.id);
    await runTransaction(db,async transaction=>{
      const latest=(await transaction.get(product)).data();
      if(latest?.version!==item.version)throw Error('The item changed. Try again.');
      transaction.update(product,{active:!item.active,version:item.version+1});
    });
    setNotice(item.active?'Item archived.':'Item restored.');
  }
  return <div className="stack"><h1>{item.name}</h1><p className="quiet">{[item.barcode,item.category,item.active?'Active':'Archived'].filter(Boolean).join(' · ')}</p>
    <dl className="detail"><dt>{tr("On hand")}</dt><dd>{stock?stock.quantity+' '+item.unit:tr('No stock record')}</dd><dt>{tr("Low-stock threshold")}</dt><dd>{stock?.threshold??'—'}</dd><dt>{tr("Selling price")}</dt><dd>{money(item.price,session.business)}</dd><dt>{tr("Purchase price per unit")}</dt><dd>{unitCost===undefined?tr('Not recorded'):money(unitCost,session.business)}</dd></dl>
    {notice&&<p role="status" className="ok">{notice}</p>}
    {task.message&&!base&&<p className="error" role="alert">{tr(task.message)}</p>}
    {!base?<div className="row wrap"><button className="primary" disabled={!online||task.busy} onClick={()=>{
      setBase(stock??{id:item.id,version:0,quantity:0,threshold:2});setQuantity(String(stock?.quantity??0));setThreshold(String(stock?.threshold??2));
      setCostInput('');setReason('');setNotice('');task.clear();movement.current=crypto.randomUUID();
    }}>{stock?tr("Adjust stock"):tr("Set opening stock")}</button>
      <button disabled={!online||task.busy} onClick={()=>void task.run(toggleArchive)}>{item.active?tr("Archive item"):tr("Restore item")}</button></div>:
    <form className="panel count stack" onSubmit={e=>{e.preventDefault();void task.run(async()=>{
      await countStock(db,session.bid,session.user.uid,base,Number(quantity),reason,movement.current,store,Number(threshold),parseUnitCost(costInput,session.business.exponent));
      setBase(undefined);setNotice('Stock saved.');
    });}}>
      <div className="form-fields">
        <label>{tr("New purchase price per unit")} ({session.business.currency})<input inputMode="decimal" value={costInput} onChange={e=>setCostInput(e.target.value)}/></label><label>{tr("On-hand quantity")}<input required type="number" min="0" max="1000000" step="1" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
        <label>{tr("Low-stock threshold")}<input required type="number" min="0" max="1000000" step="1" value={threshold} onChange={e=>setThreshold(e.target.value)}/></label>
      </div>
      {base.version>0&&<label>{tr("Reason")}<textarea required minLength={3} maxLength={240} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
      {stale&&<p className="error" role="alert">{tr("Stock changed. Cancel and reopen the adjustment.")}</p>}
      {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
      <div className="row spread"><button type="button" disabled={task.busy} onClick={()=>setBase(undefined)}>{tr("Cancel")}</button><button className="primary" disabled={!online||task.busy||stale||!changed}>{tr("Save stock")}</button></div>
    </form>}
    <section className="section lines"><h2>{tr("Recent adjustments")}</h2>{recent.length?recent.map(c=><div className="head row between" key={c.id}><span>{c.reason}<br/><small>{time(c.createdAt,session.business)}</small></span>
      <span className="end"><strong>{c.prior} → {c.quantity}</strong>{c.priorThreshold!==undefined&&c.priorThreshold!==c.threshold&&<><br/><small>Threshold {c.priorThreshold} → {c.threshold}</small></>}</span></div>):<p className="empty">{tr("No stock adjustments yet.")}</p>}</section>
  </div>;
}
function phoneAlerts(){
  return matchMedia('(max-width: 599px) and (pointer: coarse)').matches && 'Notification' in window && 'serviceWorker' in navigator;
}
function StockAlertSettings({askOnly=false}:{askOnly?:boolean}){
  const [permission,setPermission]=useState(typeof Notification==='undefined'?'default':Notification.permission);
  if(!phoneAlerts()||(askOnly&&permission!=='default'))return null;
  return <section className="section stack"><h2>{tr("Phone stock alerts")}</h2>
    <p className="quiet">{tr("Show a system notification when a new low-stock event arrives while ORDO is open.")}</p>
    {permission==='granted'?<button onClick={()=>void navigator.serviceWorker.getRegistration().then(registration=>registration?.showNotification('ORDO test notification',{body:'Example stock alert. This test did not change inventory.',tag:'ordo-test'}))}>{tr("Send test notification")}</button>:permission==='denied'?<p>{tr("Allow notifications in your device settings.")}</p>:
      <button onClick={()=>void Notification.requestPermission().then(setPermission)}>{tr("Enable stock notifications")}</button>}
  </section>;
}
function useStockAlerts(events:{id:string;when:{toMillis:()=>number}}[],online:boolean,session:Session){
  const seen=useRef<Set<string>|undefined>(undefined);
  useEffect(()=>{
    if(!online)return;
    const previous=seen.current;
    seen.current=new Set(events.map(e=>e.id));
    if(!previous||!phoneAlerts()||Notification.permission!=='granted')return;
    const now=Date.now();
    const newEvents=events.filter(e=>!previous.has(e.id)&&now-e.when.toMillis()<60_000);
    if(newEvents.length)void navigator.serviceWorker.getRegistration().then(registration=>
      registration?.showNotification('Stock needs attention',{body:'Open ORDO to view the stock alert.',tag:'ordo-stock-'+session.bid,data:{url:'/#/inbox'}})
    ).catch(()=>{});
  },[events,online,session.bid]);
}
type Detector = {detect:(image:HTMLVideoElement)=>Promise<{rawValue:string}[]>};
function Scanner({onFound}:{onFound:(code:string)=>void}){
  const DetectorClass=(window as Window & {BarcodeDetector?:new()=>Detector}).BarcodeDetector;
  const video=useRef<HTMLVideoElement>(null);
  const [active,setActive]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(!active||!DetectorClass)return;
    const detector=new DetectorClass();
    let stream:MediaStream|undefined,done=false,frame=0;
    async function scan(){
      if(done||!video.current)return;
      try{
        if(video.current.readyState>=2){
          const values=await detector.detect(video.current);
          if(values[0]&&!done){onFound(values[0].rawValue);setActive(false);return;}
        }
        if(!done)frame=window.setTimeout(()=>void scan(),120);
      }catch{if(!done){setError('Scan failed. Enter the barcode manually.');setActive(false);}}
    }
    navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false}).then(s=>{
      if(done){s.getTracks().forEach(t=>t.stop());return;}
      stream=s;
      if(video.current){video.current.srcObject=s;void scan();}
    }).catch(()=>{if(!done){setError('Camera unavailable. Enter the barcode manually.');setActive(false);}});
    return()=>{done=true;clearTimeout(frame);stream?.getTracks().forEach(t=>t.stop());};
  },[active,DetectorClass,onFound]);
  if(!DetectorClass||!navigator.mediaDevices?.getUserMedia)return <p className="quiet">{tr("Enter the barcode manually on this browser.")}</p>;
  return <div className="stack"><button className="row" onClick={()=>{setError('');setActive(!active);}}><Icon name="barcode"/>{active?tr("Close scanner"):tr("Scan barcode")}</button>{active&&<video ref={video} autoPlay muted playsInline/>}{error&&<p role="alert" className="error">{error}</p>}</div>;
}
