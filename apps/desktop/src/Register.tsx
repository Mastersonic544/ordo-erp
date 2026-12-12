import { language,setLanguage,tr } from '../../../packages/contracts/language';
import { Fragment,useEffect,useRef,useState } from 'react';
import { invoke,isTauri } from '@tauri-apps/api/core';
import { signOut } from 'firebase/auth';
import { canDo,collectCash,maxBasketLines,money,paidAmount,parseMoney,paymentChannels,paymentRevisions,receiptVat,saleLines,sellBasket,type Basket,type Payment,type PaymentChannel,type Product,type Sale,type SaleMethod } from '../../../packages/contracts/model';
import { auth,db,Icon,Logo,Connectivity,useFeed,useTask,refLabel,time,type Session } from '../../../packages/contracts/ui';
import { cleanCustomerName,saveCustomer,watchCustomers,type Customer } from '../../../packages/contracts/customers';
import { saveQuote,type Quote } from '../../../packages/contracts/quotes';
import { Quotes } from './Quotes';
import { BalancePayment } from './BalancePayment';
import './register.css';

type Draft = Basket & {method?:SaleMethod; received?:number};
const native = isTauri();
type PhoneBridge={scanBarcode:()=>void;printReceipt:()=>void};
const phone=()=>(window as Window&{OrdoPhone?:PhoneBridge}).OrdoPhone;
export function printReceipt(){
  const bridge=phone();
  if(bridge)bridge.printReceipt();else window.print();
}

export function Register({session,embedded=false}:{session:Session;embedded?:boolean}){
  const {business,bid,user,member}=session;
  const store=member.store??'main';
  const scope={tenant:bid,account:user.uid,register:member.register+(store==='main'?'':'@'+store)};
  const printKey='ordo:receipt-print:'+bid+':'+user.uid;
  const [autoPrint,setAutoPrint]=useState(()=>{try{return localStorage.getItem(printKey)==='true';}catch{return false;}});
  const [printAfter,setPrintAfter]=useState('');
  const storageKey=JSON.stringify(['ordo-basket',bid,user.uid,member.register,store]);
  const {feed,online,loading,error}=useFeed(session,true);
  const [view,setView]=useState<'sales'|'history'|'quotes'|'customers'>('sales');
  const [directorySearch,setDirectorySearch]=useState('');
  const [addCustomerOpen,setAddCustomerOpen]=useState(false);
  const [lastQuote,setLastQuote]=useState<Quote>();
  const [customerList,setCustomerList]=useState<Customer[]>([]);
  const [customersReady,setCustomersReady]=useState(false);
  const [query,setQuery]=useState(''),[category,setCategory]=useState('');
  const [draft,setDraft]=useState<Draft|null>(null),[ready,setReady]=useState(false);
  const [method,setMethod]=useState<'cash'|'unpaid'>('cash'),[received,setReceived]=useState('');
  const [channel,setChannel]=useState<PaymentChannel>('cash');
  const [selected,setSelected]=useState(''),[last,setLast]=useState<Sale>();
  const [receiptVersion,setReceiptVersion]=useState<string>();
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
  const receivedFor=(sale:Sale)=>paidAmount(sale,feed.payments);
  const moneyOf=(amount:number)=>money(amount,business);
  const effectiveMethod=draft?.method??method;
  const allowSales=canDo(member,'sales');
  const allowQuotes=business.advanced&&canDo(member,'quotes');
  const allowCreateCustomer=canDo(member,'customers');
  const customerInput=cleanCustomerName(draft?.customer??'');
  const matches=customerInput?customerList.filter(row=>row.name.toLowerCase().includes(customerInput.toLowerCase())).slice(0,6):[];
  const existingCustomer=customerList.find(row=>row.name.toLowerCase()===customerInput.toLowerCase());
  useEffect(()=>{
    setCustomersReady(false);setCustomerList([]);
    if(!business.advanced)return;
    return watchCustomers(db,bid,member.role==='owner'?'':store,rows=>{setCustomerList(rows);setCustomersReady(true);},()=>setCustomersReady(false));
  },[bid,store,member.role,business.advanced]);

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
    if(!printAfter||last?.id!==printAfter)return;
    setPrintAfter('');
    printReceipt();
  },[printAfter,last?.id]);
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
  function addBarcode(value:string){
    const scanned=value.trim().toLowerCase();
    const product=feed.products.find(row=>row.active&&(row.barcode.toLowerCase()===scanned||row.sku.toLowerCase()===scanned));
    if(product)add(product,true);
    else setQuery(value);
  }
  useEffect(()=>{
    const scanned=(event:Event)=>{const value=(event as CustomEvent<string>).detail;if(view==='sales'&&value)addBarcode(value);};
    window.addEventListener('ordo:barcode',scanned);
    return ()=>window.removeEventListener('ordo:barcode',scanned);
  });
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
    if(effectiveMethod==='unpaid'&&!customer&&!draft.method&&!business.advanced)throw Error('Enter the customer name for an unpaid sale.');
    const amount=draft.received??(business.advanced?(received.trim()?parseMoney(received,business.exponent):0):
      effectiveMethod==='cash'?parseMoney(received,business.exponent):0);
    const saleMethod=draft.method??(business.advanced?(amount>=total?'cash':'deposit'):effectiveMethod);
    if(saleMethod==='cash'&&amount<total)throw Error('Cash received must cover the total.');
    const paymentChannel=draft.method?draft.channel:business.advanced&&channel!=='cash'&&amount>0?channel:undefined;
    if(paymentChannel&&paymentChannel!=='cash'&&amount>total)throw Error('The payment exceeds the current balance.');
    const basket=business.advanced&&!draft.method?await linkCustomer(draft):draft;
    const pending={...basket,customer:basket.customer?.trim()??'',method:saleMethod,received:amount,channel:paymentChannel};
    await persist(pending);
    try{
      const sale=await sellBasket(db,bid,user.uid,member.register,store,business.currency,pending,saleMethod,amount);
      setLast(sale);
      setReceived('');
      await persist(null);
      if(autoPrint)setPrintAfter(sale.id);
    }catch(e){
      if(e instanceof Error&&['Price or product changed. Re-add the item.','Insufficient current stock.','Check cash received.','Enter the customer name for an unpaid sale.'].includes(e.message))
        await persist({...basket,method:undefined,received:undefined});
      throw e;
    }
  }
  async function linkCustomer(basket:Draft){
    if(!customerInput)throw Error('Enter a customer name.');
    if(basket.customerId)return basket;
    if(!customersReady)throw Error('Wait for the customer list to load.');
    if(!existingCustomer&&!allowCreateCustomer)throw Error('Ask the owner to add this customer before checkout.');
    const linked=existingCustomer??await saveCustomer(db,bid,store,customerInput,{phone:basket.customerPhone?.trim()??'',address:'',notes:''},undefined,user.uid);
    const tied={...basket,customer:linked.name,customerId:linked.id,customerPhone:basket.customerPhone?.trim()??''};
    await persist(tied);
    return tied;
  }
  async function quote(){
    if(!draft||draft.method||!online)return;
    const amount=received.trim()?parseMoney(received,business.exponent):0;
    if(amount>total)throw Error('Check the proposed deposit.');
    const linked=await linkCustomer(draft);
    const saved=await saveQuote(db,bid,user.uid,store,business.currency,linked,amount);
    await persist(null);setReceived('');setLast(undefined);setLastQuote(saved);setView('quotes');
  }
  function openHistory(id=''){setView('history');setSelected(id);setReceiptVersion(undefined);task.clear();}
  const shown=view==='quotes'?undefined:receipt??last;
  const versions=receipt?paymentRevisions(receipt,feed.payments):[];
  const revision=receiptVersion==='original'?undefined:versions.find(row=>row.id===receiptVersion)??versions[0];
  const printablePaid=shown?(receiptVersion==='original'?(shown.method==='unpaid'?0:Math.min(shown.total,shown.received)):revision?.cumulative??receivedFor(shown)):0;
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
      {allowQuotes&&<button className={view==='quotes'?'selected':'flat'} onClick={()=>{setLastQuote(undefined);setView('quotes');}}><Icon name="quote"/>{tr("Quotes")}</button>}
      {business.advanced&&member.role==='cashier'&&<button className={view==='customers'?'selected':'flat'} onClick={()=>{task.clear();setView('customers');}}><Icon name="customers"/>{tr("Customers")}</button>}
      {!embedded&&<label>{tr("Language")}<select value={language()} onChange={e=>setLanguage(e.target.value==='fr'?'fr':'en')}><option value="en">English</option><option value="fr">Français</option></select></label>}
      {!embedded&&<button className="logout" onClick={()=>void signOut(auth)}>{tr("Sign out")}</button>}
    </aside>
    <Content className="register-content">
      {(error||task.message)&&<p className="error" role="alert">{tr(error||task.message)}</p>}
      {!online&&!loading&&<p className="quiet">{tr("Stock may be stale. Checkout requires a connection.")}</p>}
      {view==='quotes'&&allowQuotes?<Quotes session={session} initial={lastQuote}/>:view==='customers'&&business.advanced?
        <section className="workspace stack"><h1>{tr("Customers")}</h1>
          {allowCreateCustomer&&<button className="primary" onClick={()=>setAddCustomerOpen(!addCustomerOpen)}>{tr(addCustomerOpen?'Cancel':'Add customer')}</button>}
          {allowCreateCustomer&&addCustomerOpen&&<form className="panel stack" onSubmit={event=>{
            event.preventDefault();
            const form=new FormData(event.currentTarget);
            void task.run(async()=>{
              await saveCustomer(db,bid,store,String(form.get('name')??''),{
                phone:String(form.get('phone')??'').trim(),address:'',notes:'',
              },undefined,user.uid);
              setDirectorySearch('');setAddCustomerOpen(false);
            });
          }}>
            <label>{tr("Customer name")}<input required name="name" maxLength={120}/></label>
            <label>{tr("Phone (optional)")}<input name="phone" type="tel" maxLength={40}/></label>
            <button className="primary" disabled={!online||task.busy}>{tr("Save customer")}</button>
          </form>}
          <label>{tr("Search customers")}<input type="search" value={directorySearch} onChange={event=>setDirectorySearch(event.target.value)}/></label>
          <div className="lines">{customerList.filter(customer=>customer.name.toLowerCase().includes(directorySearch.trim().toLowerCase()))
            .sort((first,second)=>first.name.localeCompare(second.name)).map(customer=><p className="head" key={customer.id}>{customer.name}</p>)}</div>
        </section>:view!=='history'&&(allowSales||allowQuotes)?<>
        <div className="row between title-line"><h1>{tr("Checkout")}</h1><span className="quiet shortcuts">{tr("F2 Search · F4 Checkout")}</span></div>
        <div className="board"><div className="stack">
          <section className="panel catalog"><h2>{tr("Items")}</h2><form className="row search-tools" onSubmit={e=>{
            e.preventDefault();
            const match=lookup&&(feed.products.find(p=>p.active&&(p.barcode.toLowerCase()===lookup||p.sku.toLowerCase()===lookup))??(products.length===1?products[0]:undefined));
            if(match)add(match,true);
          }}><input ref={search} aria-label={tr("Search catalog")} type="search" placeholder={tr("Search by name or barcode")} value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label={tr("Category")} value={category} onChange={e=>setCategory(e.target.value)}><option value="">{tr("All categories")}</option>{categories.map(x=><option key={x}>{x}</option>)}</select>
          {phone()&&<button type="button" onClick={()=>phone()?.scanBarcode()}><Icon name="barcode"/> {tr("Scan barcode")}</button>}</form>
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
          {last&&<div className="panel row between wrap sale-complete"><p className="ok" role="status">Sale recorded · {refLabel(last.id)}</p><div className="row wrap"><button onClick={()=>openHistory(last.id)}>{tr("Open receipt")}</button><button onClick={printReceipt}>{tr("Print receipt")}</button></div></div>}
        </div><section className="panel checkout stack"><h2>{tr("Payment")}</h2><div className="row between"><span>{tr("Total")}</span><strong className="grand">{moneyOf(total)}</strong></div>
          {!business.advanced&&<label>{tr("Payment method")}<select disabled={!!draft?.method||task.busy} value={effectiveMethod} onChange={e=>setMethod(e.target.value==='cash'?'cash':'unpaid')}><option value="cash">{tr("Cash")}</option><option value="unpaid">{tr("On account")}</option></select></label>}
          {draft&&<label>{tr(business.advanced||effectiveMethod==='unpaid'?"Customer name (required)":"Customer name (optional)")}<input maxLength={120} value={draft.customer??''} disabled={!!draft.method||task.busy} onChange={e=>setDraft({...draft,customer:e.target.value,customerId:undefined})}/></label>}
          {draft&&business.advanced&&<>
            {!draft.customerId&&!draft.method&&matches.length>0&&<ul className="customer-matches" aria-label={tr("Matching customers")}>{matches.map(customer=><li key={customer.id}>
              <button type="button" onClick={()=>setDraft({...draft,customer:customer.name,customerId:customer.id})}>{customer.name}</button>
            </li>)}</ul>}
            <label>{tr("Payment method")}<select value={draft.method?draft.channel??'cash':channel} disabled={!!draft.method||task.busy}
              onChange={e=>setChannel(e.target.value as PaymentChannel)}>
              {Object.entries(paymentChannels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            </select></label>
          </>}
          {(business.advanced||effectiveMethod==='cash')&&<><label>{tr(business.advanced?"Amount paid or proposed deposit":"Cash received")}<input inputMode="decimal" placeholder={(0).toFixed(business.exponent)} disabled={!!draft?.method||task.busy} value={draft?.received==null?received:(draft.received/10**business.exponent).toFixed(business.exponent)} onChange={e=>setReceived(e.target.value)}/></label>
          {!business.advanced&&<div className="row between"><span>{tr("Change")}</span><strong>{change===undefined?'—':moneyOf(change)}</strong></div>}</>}
          {allowSales&&<label className="row receipt-print-option"><input type="checkbox" checked={autoPrint} onChange={e=>{
            const enabled=e.target.checked;setAutoPrint(enabled);try{localStorage.setItem(printKey,String(enabled));}catch{}
          }}/>{tr("Print receipt after sale")}</label>}
          <div className="row wrap checkout-actions">
            {allowSales&&<button ref={finalizeButton} className="primary" disabled={!draft||!online||task.busy||!ready||(business.advanced&&!customerInput)} onClick={()=>void task.run(finalize)}>{tr(draft?.method?'Retry checkout':'Finalize sale')}</button>}
            {allowQuotes&&<button disabled={!draft||!customerInput||!online||task.busy||!!draft.method} onClick={()=>void task.run(quote)}>{tr("Create quote")}</button>}
          </div>
        </section></div>
      </>:<section className="workspace stack"><h1>{tr("Receipts")}</h1>{receipt?
        <div className="panel stack"><button className="flat row" onClick={()=>openHistory()}><Icon name="back"/> {tr("All receipts")}</button>
          <Receipt sale={receipt} amountPaid={printablePaid} revision={revision} session={session} storeName={feed.stores.find(s=>s.id===receipt.store)?.name??business.storeName}/>
          <div className="row wrap"><button onClick={printReceipt}>{tr("Print receipt")}</button>
          {allowSales&&!business.advanced&&!versions.length&&receivedFor(receipt)<receipt.total&&<button className="primary" disabled={!online||task.busy} onClick={()=>{
            if(window.confirm('Record '+moneyOf(receipt.total-receivedFor(receipt))+' in cash for this receipt?'))void task.run(()=>collectCash(db,bid,receipt,user.uid));
          }}>{tr("Record cash payment")}</button>}</div>
          {(business.advanced||versions.length>0)&&allowSales&&<BalancePayment key={receipt.id} session={session} sale={receipt} paid={receivedFor(receipt)} online={online} versions={versions} selected={receiptVersion} onSelect={setReceiptVersion}/>}
        </div>:<div className="panel lines">{feed.sales.length?feed.sales.map(s=><button className="list-button" key={s.id} onClick={()=>openHistory(s.id)}>
          <span>{s.customer||s.name}<br/><small>{refLabel(s.id)} · {time(s.createdAt,business)} · {tr(receivedFor(s)>=s.total?"Paid":receivedFor(s)>0?"Partially paid":"Unpaid")}</small></span><strong>{moneyOf(s.total)}</strong></button>):<p className="empty">{tr("No receipts yet.")}</p>}</div>}</section>}
      {shown&&<div className="receipt"><Receipt sale={shown} amountPaid={printablePaid} revision={revision} session={session} storeName={feed.stores.find(s=>s.id===shown.store)?.name??business.storeName}/></div>}
    </Content></div>;
}

export function Receipt({sale,amountPaid,revision,session,storeName}:{sale:Sale;amountPaid:number;revision?:Payment;session:Session;storeName:string}){
  const b=session.business;
  const tax=receiptVat(sale);
  const byRate=new Map<number,number>();
  if(tax)for(const line of saleLines(sale)){
    const rate=line.vatRateBps??0;
    byRate.set(rate,(byRate.get(rate)??0)+(line.vatAmount??0));
  }
  return <article className="stack purchase-receipt" data-paper={b.receiptWidth??'a4'}><div>{b.receiptLogo&&<img className="receipt-logo" src={b.receiptLogo} alt=""/>}<h2>{b.name}</h2><p>{storeName} · Register {sale.register}</p><p>{tr("Receipt")} {refLabel(sale.id)}{revision&&'-'+revision.sequence} · {time(revision?.createdAt??sale.createdAt,b)}</p>{sale.customer&&<p>{tr("Customer")} {sale.customer}{sale.customerPhone?' · '+sale.customerPhone:''}</p>}</div>
    <table className="table"><thead><tr><th>{tr("Item")}</th><th className="number">{tr("Qty")}</th><th className="number">{tr("Unit price")}</th><th className="number">{tr("Amount")}</th></tr></thead>
    <tbody>{saleLines(sale).map(line=><tr key={line.product}><td>{line.name}</td><td className="number">{line.quantity}</td><td className="number">{money(line.price,b)}</td><td className="number">{money(line.price*line.quantity,b)}</td></tr>)}</tbody></table>
    <dl className="detail">{tax&&<><dt>{tr("Subtotal (HT)")}</dt><dd>{money(tax.net,b)}</dd>
    {[...byRate].sort(([a],[b])=>a-b).map(([rate,amount])=><Fragment key={rate}>
      <dt>{rate===0?tr("No TVA"):'TVA '+new Intl.NumberFormat(language(),{style:'percent',maximumFractionDigits:2}).format(rate/10000)}</dt><dd>{money(amount,b)}</dd>
    </Fragment>)}</>}
    <dt>{tr(tax?"Total (TTC)":"Total")}</dt><dd><strong>{money(sale.total,b)}</strong></dd><dt>{tr("Payment")}</dt><dd>{tr(amountPaid>=sale.total?"Paid":amountPaid>0?"Partially paid":"Unpaid")}</dd>
    {sale.method!=='cash'&&<><dt>{tr("Amount paid")}</dt><dd>{money(amountPaid,b)}</dd><dt>{tr("Balance due")}</dt><dd>{money(sale.total-amountPaid,b)}</dd></>}
    {revision&&<><dt>{tr("Latest payment")} · {paymentChannels[revision.method]}</dt><dd>{money(revision.amount,b)}</dd>{revision.method==='cash'&&<><dt>{tr("Change")}</dt><dd>{money((revision.tendered??revision.amount)-revision.amount,b)}</dd></>}</>}
    {sale.channel&&<><dt>{tr("Payment method")}</dt><dd>{paymentChannels[sale.channel]}</dd></>}
    {sale.method==='cash'&&(!sale.channel||sale.channel==='cash')&&<><dt>{tr("Cash received")}</dt><dd>{money(sale.received,b)}</dd><dt>{tr("Change")}</dt><dd>{money(sale.received-sale.total,b)}</dd></>}</dl></article>;
}

