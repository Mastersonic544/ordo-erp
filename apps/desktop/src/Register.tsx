import { language,setLanguage,tr } from '../../../packages/contracts/language';
import { Fragment,useEffect,useRef,useState } from 'react';
import { invoke,isTauri } from '@tauri-apps/api/core';
import { signOut } from 'firebase/auth';
import { collectCash,maxBasketLines,money,parseMoney,receiptVat,saleLines,sellBasket,type Basket,type Product,type Sale } from '../../../packages/contracts/model';
import { auth,db,Icon,Logo,Connectivity,useFeed,useTask,refLabel,time,type Session } from '../../../packages/contracts/ui';
import './register.css';

type Draft = Basket & {method?:'cash'|'unpaid'; received?:number};
const native = isTauri();

export function Register({session,embedded=false}:{session:Session;embedded?:boolean}){
  const {business,bid,user,member}=session;
  const store=member.store??'main';
  const scope={tenant:bid,account:user.uid,register:member.register+(store==='main'?'':'@'+store)};
  const storageKey=JSON.stringify(['ordo-basket',bid,user.uid,member.register,store]);
  const {feed,online,loading,error}=useFeed(session,true);
  const [view,setView]=useState<'sales'|'history'>('sales');
  const [query,setQuery]=useState(''),[category,setCategory]=useState('');
  const [draft,setDraft]=useState<Draft|null>(null),[ready,setReady]=useState(false);
  const [method,setMethod]=useState<'cash'|'unpaid'>('cash'),[received,setReceived]=useState('');
  const [selected,setSelected]=useState(''),[last,setLast]=useState<Sale>();
  const search=useRef<HTMLInputElement>(null),finalizeButton=useRef<HTMLButtonElement>(null);
  const task=useTask();
  const lines=draft?.lines??[];
  const total=lines.reduce((sum,line)=>sum+line.price*line.quantity,0);
  const lookup=query.trim().toLowerCase();
  const stock=(id:string)=>feed.stocks.find(s=>s.id===id);
  const currentStore=feed.stores.find(s=>s.id===store)?.name??business.storeName;
  const categories=[...new Set(feed.products.filter(p=>p.active).map(p=>p.category).filter(Boolean))].sort();
  const searchWords=lookup.split(/\s+/).filter(Boolean);
  const products=feed.products.filter(product=>{
    const searchable=[product.name,product.sku,product.barcode,product.category].join(' ').toLowerCase();
    return product.active&&(!category||product.category===category)&&searchWords.every(word=>searchable.includes(word));
  }).sort((first,second)=>Number(!!stock(second.id)?.quantity)-Number(!!stock(first.id)?.quantity)||first.name.localeCompare(second.name));
  const receipt=feed.sales.find(s=>s.id===selected)??(last?.id===selected?last:undefined);
  const payment=(id:string)=>feed.payments.find(p=>p.id===id);
  const moneyOf=(amount:number)=>money(amount,business);
  const effectiveMethod=draft?.method??method;

  useEffect(()=>{
    let current=true;
    void task.run(async()=>{
      const saved=native?await invoke<Draft|null>('load_basket',scope):JSON.parse(sessionStorage.getItem(storageKey)??'null') as Draft|null;
      if(!current)return;
      setDraft(saved);
      setReady(true);
    });
    return ()=>{current=false;};
  },[storageKey]);
  useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
      if(e.key==='F2'||e.key==='F4'){
        e.preventDefault();
        setView('sales');
        requestAnimationFrame(()=> (e.key==='F2'?search:finalizeButton).current?.focus());
      }
      if(e.key==='Escape'){setSelected('');setQuery('');}
    };
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[]);

  async function persist(next:Draft|null){
    if(native)await invoke('save_basket',{...scope,basket:next}).catch(e=>{throw Error(String(e));});
    else if(next)sessionStorage.setItem(storageKey,JSON.stringify(next));
    else sessionStorage.removeItem(storageKey);
    setDraft(next);
  }
  function add(product:Product,fromSearch=false){
    void task.run(async()=>{
      if(!ready||draft?.method)return;
      const existing=lines.find(l=>l.product===product.id);
      if(!existing&&lines.length>=maxBasketLines)throw Error('A basket can hold up to '+maxBasketLines+' different items.');
      const quantity=(existing?.quantity??0)+1;
      if(quantity>999||quantity>(stock(product.id)?.quantity??0))throw Error('Available stock is below the requested quantity.');
      const line={product:product.id,quantity,price:product.price,version:product.version};
      await persist({...draft,id:draft?.id??crypto.randomUUID(),lines:existing?lines.map(l=>l.product===product.id?line:l):[...lines,line]});
      if(fromSearch){setQuery('');search.current?.focus();}
    });
  }
  function changeQuantity(productId:string,quantity:number){
    if(!draft||draft.method||task.busy||!Number.isInteger(quantity)||quantity<0)return;
    const current=lines.find(line=>line.product===productId);
    if(!current||quantity===current.quantity)return;
    if(quantity>current.quantity&&quantity>Math.min(999,stock(productId)?.quantity??0)){
      void task.run(async()=>{throw Error('Available stock is below the requested quantity.');});
      return;
    }
    const next=quantity===0?lines.filter(line=>line.product!==productId):
      lines.map(line=>line.product===productId?{...line,quantity}:line);
    void task.run(()=>persist(next.length?{...draft,lines:next}:null));
  }
  async function finalize(){
    if(!draft||!online)return;
    const customer=draft.customer?.trim()??'';
    if(effectiveMethod==='unpaid'&&!customer&&!draft.method)throw Error('Enter the customer name for an unpaid sale.');
    const amount=draft.received??(effectiveMethod==='cash'?parseMoney(received,business.exponent):0);
    if(effectiveMethod==='cash'&&amount<total)throw Error('Cash received must cover the total.');
    const pending={...draft,customer,method:effectiveMethod,received:amount};
    await persist(pending);
    try{
      const sale=await sellBasket(db,bid,user.uid,member.register,store,business.currency,pending,effectiveMethod,amount);
      setLast(sale);
      setReceived('');
      await persist(null);
    }catch(e){
      if(e instanceof Error&&['Price or product changed. Re-add the item.','Insufficient current stock.','Check cash received.','Enter the customer name for an unpaid sale.'].includes(e.message))
        await persist({...draft,method:undefined,received:undefined});
      throw e;
    }
  }
  function openHistory(id=''){setView('history');setSelected(id);task.clear();}
  const shown=receipt??last;
  let change:number|undefined;
  if(effectiveMethod==='cash'&&(draft?.received!=null||received))try{
    change=Math.max(0,(draft?.received??parseMoney(received,business.exponent))-total);
  }catch{/* Checkout displays the validation error. */}
  const Content=embedded?'div':'main';
  return <div className={embedded?'register embedded-register':'register'}>{!embedded&&<header className="row between wrap"><div className="row wrap"><Logo/><span className="muted">{currentStore}</span></div>
    <div className="row"><span>Register {member.register}</span><Connectivity online={online} loading={loading}/></div></header>}
    <aside className="rail" aria-label={tr("Register navigation")}>
      <button className={view==='sales'?'selected':'flat'} onClick={()=>{setView('sales');setSelected('');task.clear();}}><Icon name="sales"/>{tr("Sales")}</button>
      <button className={view==='history'?'selected':'flat'} onClick={()=>openHistory()}><Icon name="history"/>{tr("Receipts")}</button>
      {!embedded&&<label>{tr("Language")}<select value={language()} onChange={e=>setLanguage(e.target.value==='fr'?'fr':'en')}><option value="en">English</option><option value="fr">Français</option></select></label>}
      {!embedded&&<button className="logout" onClick={()=>void signOut(auth)}>{tr("Sign out")}</button>}
    </aside>
    <Content className="register-content">
      {(error||task.message)&&<p className="error" role="alert">{tr(error||task.message)}</p>}
      {!online&&!loading&&<p className="quiet">{tr("Stock may be stale. Checkout requires a connection.")}</p>}
      {view==='sales'?<>
        <div className="row between title-line"><h1>{tr("Checkout")}</h1><span className="quiet shortcuts">{tr("F2 Search · F4 Checkout")}</span></div>
        <div className="board"><div className="stack">
          <section className="panel catalog"><h2>{tr("Items")}</h2><form className="row search-tools" onSubmit={e=>{
            e.preventDefault();
            const match=lookup&&(feed.products.find(p=>p.active&&(p.barcode.toLowerCase()===lookup||p.sku.toLowerCase()===lookup))??(products.length===1?products[0]:undefined));
            if(match)add(match,true);
          }}><input ref={search} aria-label={tr("Search catalog")} type="search" placeholder={tr("Search by name or barcode")} value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label={tr("Category")} value={category} onChange={e=>setCategory(e.target.value)}><option value="">{tr("All categories")}</option>{categories.map(x=><option key={x}>{x}</option>)}</select></form>
          <div className="body-rows">
            {products.length>0?<ul className="catalog-grid">{products.map(product=>{
              const quantity=lines.find(line=>line.product===product.id)?.quantity??0;
              const available=stock(product.id)?.quantity??0;
              const canAdd=ready&&!task.busy&&!draft?.method&&quantity<Math.min(available,999)&&(quantity>0||lines.length<maxBasketLines);
              return <li key={product.id}><button type="button" className="catalog-item" disabled={!canAdd}
                aria-label={(language()==='fr'?'Ajouter ':'Add ')+product.name} onClick={()=>add(product)}>
                <strong>{product.name}</strong>{product.category&&<small>{product.category}</small>}
                <span className="catalog-meta"><strong>{moneyOf(product.price)}</strong>
                  <span className={available<=quantity?'warn':'muted'}>{available===0?'Out of stock':available<=quantity?'All in cart':available+(language()==='fr'?' en stock':' in stock')}</span></span>
                <span className="catalog-action">{quantity>0?quantity+(language()==='fr'?' dans le panier':' in cart'):available>0?'Add to cart':'Unavailable'}{canAdd&&<span aria-hidden="true">+</span>}</span>
              </button></li>;
            })}</ul>:<p className="empty" role="status">{loading?tr("Loading items…"):tr("No matching items.")}</p>}
          </div>
          {lines.length>=maxBasketLines&&<p className="quiet">{tr("Cart limit reached. Remove a line to add a different item.")}</p>}
          </section>
          <section className="panel basket"><div className="row between"><h2>{tr("Cart")}</h2><small aria-live="polite">{lines.reduce((sum,line)=>sum+line.quantity,0)} items</small></div>
            {lines.length===0?<p className="empty">{tr("Choose an item from the list or scan its barcode.")}</p>:
              <div className="lines">{lines.map(line=>{
                const name=feed.products.find(product=>product.id===line.product)?.name??line.product;
                const locked=task.busy||!!draft?.method;
                const max=Math.min(999,stock(line.product)?.quantity??0);
                return <div className="row between wrap basket-line" key={line.product}>
                  <div><strong>{name}</strong><br/><small>{moneyOf(line.price)} each</small></div>
                  <div className="row cart-controls">
                    <div className="quantity-controls" role="group" aria-label={'Quantity for '+name}>
                      <button aria-label={'Decrease quantity of '+name} disabled={locked||line.quantity===1} onClick={()=>changeQuantity(line.product,line.quantity-1)}>−</button>
                      <input type="number" key={line.quantity} aria-label={'Quantity for '+name} min="1" max={Math.max(line.quantity,max)} disabled={locked}
                        defaultValue={line.quantity} onBlur={e=>{
                          const quantity=e.target.valueAsNumber;
                          e.target.value=String(line.quantity);
                          if(quantity>=1)changeQuantity(line.product,quantity);
                        }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
                      <button aria-label={'Increase quantity of '+name} disabled={locked||line.quantity>=max} onClick={()=>changeQuantity(line.product,line.quantity+1)}>+</button>
                    </div>
                    <strong>{moneyOf(line.price*line.quantity)}</strong>
                    <button aria-label={tr('Remove')+' '+name} disabled={locked} onClick={()=>changeQuantity(line.product,0)}>{tr("Remove")}</button>
                  </div>
                </div>;
              })}</div>}
          </section>
          {last&&<div className="panel row between wrap sale-complete"><p className="ok" role="status">Sale recorded · {refLabel(last.id)}</p><div className="row wrap"><button onClick={()=>openHistory(last.id)}>{tr("Open receipt")}</button><button onClick={()=>window.print()}>{tr("Print receipt")}</button></div></div>}
        </div><section className="panel checkout stack"><h2>{tr("Payment")}</h2><div className="row between"><span>{tr("Total")}</span><strong className="grand">{moneyOf(total)}</strong></div>
          <label>{tr("Payment method")}<select disabled={!!draft?.method||task.busy} value={effectiveMethod} onChange={e=>setMethod(e.target.value==='cash'?'cash':'unpaid')}><option value="cash">{tr("Cash")}</option><option value="unpaid">{tr("On account")}</option></select></label>
          {draft&&<label>Customer name {effectiveMethod==='unpaid'?'(required)':'(optional)'}<input maxLength={120} value={draft.customer??''} disabled={!!draft.method||task.busy} onChange={e=>setDraft({...draft,customer:e.target.value})}/></label>}
          {effectiveMethod==='cash'&&<><label>{tr("Cash received")}<input inputMode="decimal" placeholder={(0).toFixed(business.exponent)} disabled={!!draft?.method||task.busy} value={draft?.received==null?received:(draft.received/10**business.exponent).toFixed(business.exponent)} onChange={e=>setReceived(e.target.value)}/></label>
          <div className="row between"><span>{tr("Change")}</span><strong>{change===undefined?'—':moneyOf(change)}</strong></div></>}
          <button ref={finalizeButton} className="primary" disabled={!draft||!online||task.busy||!ready} onClick={()=>void task.run(finalize)}>{draft?.method?'Retry checkout':'Finalize sale'}</button>
        </section></div>
      </>:<section className="workspace stack"><h1>{tr("Receipts")}</h1>{receipt?
        <div className="panel stack"><button className="flat row" onClick={()=>openHistory()}><Icon name="back"/> {tr("All receipts")}</button>
          <Receipt sale={receipt} paid={!!payment(receipt.id)} session={session} storeName={feed.stores.find(s=>s.id===receipt.store)?.name??business.storeName}/>
          <div className="row wrap"><button onClick={()=>window.print()}>{tr("Print receipt")}</button>
          {!payment(receipt.id)&&receipt.method==='unpaid'&&<button className="primary" disabled={!online||task.busy} onClick={()=>{
            if(window.confirm('Record '+moneyOf(receipt.total)+' in cash for this receipt?'))void task.run(()=>collectCash(db,bid,receipt,user.uid));
          }}>{tr("Record cash payment")}</button>}</div>
        </div>:<div className="panel lines">{feed.sales.length?feed.sales.map(s=><button className="list-button" key={s.id} onClick={()=>openHistory(s.id)}>
          <span>{s.customer||s.name}<br/><small>{refLabel(s.id)} · {time(s.createdAt,business)} · {payment(s.id)||s.method==='cash'?tr("Paid"):tr("Unpaid")}</small></span><strong>{moneyOf(s.total)}</strong></button>):<p className="empty">{tr("No receipts yet.")}</p>}</div>}</section>}
      {shown&&<div className="receipt"><Receipt sale={shown} paid={!!payment(shown.id)} session={session} storeName={feed.stores.find(s=>s.id===shown.store)?.name??business.storeName}/></div>}
    </Content></div>;
}

export function Receipt({sale,paid,session,storeName}:{sale:Sale;paid:boolean;session:Session;storeName:string}){
  const b=session.business;
  const tax=receiptVat(sale);
  const byRate=new Map<number,number>();
  if(tax)for(const line of saleLines(sale)){
    const rate=line.vatRateBps??0;
    byRate.set(rate,(byRate.get(rate)??0)+(line.vatAmount??0));
  }
  return <article className="stack"><div><h2>{b.name}</h2><p>{storeName} · Register {sale.register}</p><p>{tr("Receipt")} {refLabel(sale.id)} · {time(sale.createdAt,b)}</p>{sale.customer&&<p>Customer {sale.customer}</p>}</div>
    <table className="table"><thead><tr><th>{tr("Item")}</th><th className="number">{tr("Qty")}</th><th className="number">{tr("Unit price")}</th><th className="number">{tr("Amount")}</th></tr></thead>
    <tbody>{saleLines(sale).map(line=><tr key={line.product}><td>{line.name}</td><td className="number">{line.quantity}</td><td className="number">{money(line.price,b)}</td><td className="number">{money(line.price*line.quantity,b)}</td></tr>)}</tbody></table>
    <dl className="detail">{tax&&<><dt>{tr("Subtotal (HT)")}</dt><dd>{money(tax.net,b)}</dd>
    {[...byRate].sort(([a],[b])=>a-b).map(([rate,amount])=><Fragment key={rate}>
      <dt>{rate===0?tr("No TVA"):'TVA '+new Intl.NumberFormat(language(),{style:'percent',maximumFractionDigits:2}).format(rate/10000)}</dt><dd>{money(amount,b)}</dd>
    </Fragment>)}</>}
    <dt>{tr(tax?"Total (TTC)":"Total")}</dt><dd><strong>{money(sale.total,b)}</strong></dd><dt>{tr("Payment")}</dt><dd>{paid||sale.method==='cash'?tr("Paid · Cash"):tr("Unpaid")}</dd>
    {sale.method==='cash'&&<><dt>{tr("Cash received")}</dt><dd>{money(sale.received,b)}</dd><dt>{tr("Change")}</dt><dd>{money(sale.received-sale.total,b)}</dd></>}</dl></article>;
}

