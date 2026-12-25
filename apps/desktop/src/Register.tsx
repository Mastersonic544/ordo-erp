import {Scanner} from '../../../packages/contracts/Barcode';
import {ItemImage} from '../../../packages/contracts/ItemImage';
import { language,setLanguage,tr } from '../../../packages/contracts/language';
import { useEffect,useMemo,useRef,useState,type ReactNode } from 'react';
import { invoke,isTauri } from '@tauri-apps/api/core';
import { sellsOnCredit,basketLineLimit,canDo,collectCash,discountedLineTotal,money,paidAmount,parseMoney,paymentChannels,paymentRevisions,noteRefusal,priceBasket,productReference,sellBasket,serviceRefuses,within,type Basket,type Payment,type PaymentChannel,type Product,type Sale,type SaleMethod } from '../../../packages/contracts/model';
import { db,Icon,Logo,MobileMenu,Connectivity,useFeed,useScanToSearch,useShown,useTask,refLabel,time,type Session } from '../../../packages/contracts/ui';
import { cleanCustomerName,saveCustomer,watchCustomers,type Customer } from '../../../packages/contracts/customers';
import { saveQuote,type Quote } from '../../../packages/contracts/quotes';
import { Quotes } from './Quotes';
import { AutoPrintOption,BillFormatSelect,ReceiptDocument,useAutoPrint,useBillFormat,useBillTemplates } from '../../../packages/contracts/Bill';
import type { BillSize,BillTemplate } from '../../../packages/contracts/billDefaults';
import { BalancePayment } from './BalancePayment';
import {leave,localSaleOf,sellLocally,SyncButton,takenLocally,useLocalSales} from '../../../packages/contracts/offline';
import {TimeClock} from '../../../packages/contracts/TimeClock';
import {printPage} from '../../../packages/contracts/pdfDelivery';
import './register.css';

type Draft = Basket & {method?:SaleMethod; received?:number};
type View='sales'|'history'|'quotes'|'quote-new'|'customers'|'manufacturing'|'delivery';
function DiscountField({label,amount=0,rate,currency,exponent,disabled,onApply}:{
  label:string;amount?:number;rate?:number;currency:string;exponent:number;disabled:boolean;onApply:(value:string,percent:boolean)=>void;
}){
  const percent=rate!=null;
  const saved=percent?(rate?String(rate/100):''):(amount?String(amount/10**exponent):'');
  const [editing,setEditing]=useState<string>();
  const mode=percent?tr("Percent"):tr("Amount")+' ('+currency+')';
  const toggle=useRef<HTMLButtonElement>(null);
  function apply(value:string,asPercent:boolean){
    setEditing(undefined);
    if(value!==saved||asPercent!==percent)onApply(value,asPercent);
  }
  return <fieldset className="discount-field">
    <legend>{label.split(' · ')[0]}</legend>
    <div className="discount-controls">
      <input type="text" inputMode="decimal" autoComplete="off" aria-label={label+' · '+mode} placeholder="0" disabled={disabled}
        value={editing??saved} onChange={event=>setEditing(event.target.value)}
        onKeyDown={event=>{
          if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}
          if(event.key==='Escape')setEditing(undefined);
        }}
        onBlur={event=>{
          if(event.relatedTarget!==toggle.current)apply(event.currentTarget.value.trim(),percent);
        }}/>
      <button type="button" ref={toggle} disabled={disabled} aria-pressed={percent}
        title={mode} aria-label={label+' · '+tr("Discount type")+' · '+mode}
        onMouseDown={event=>event.preventDefault()}
        onClick={()=>apply((editing??saved).trim(),!percent)}
        onBlur={event=>{
          if(editing!==undefined&&!event.currentTarget.parentElement?.contains(event.relatedTarget))apply(editing.trim(),percent);
        }}>{percent?'%':'123'}</button>
    </div>
  </fieldset>;
}
const native = isTauri();
const nameOrder=new Intl.Collator();
type PhoneBridge={scanBarcode:()=>void};
const phone=()=>(window as Window&{OrdoPhone?:PhoneBridge}).OrdoPhone;

export function Register({session,embedded=false,renderManufacturing,delivery,storePicker}:{session:Session;embedded?:boolean;renderManufacturing?:(products:Product[],online:boolean,storeName:string)=>ReactNode;delivery?:ReactNode;storePicker?:ReactNode}){
  const {business,bid,user,member}=session;
  const store=member.store??'main';
  const scope={tenant:bid,account:user.uid,register:member.register+(store==='main'?'':'@'+store)};
  const [autoPrint,setAutoPrint]=useAutoPrint(session);
  const [printAfter,setPrintAfter]=useState('');
  const storageKey=JSON.stringify(['ordo-basket',bid,user.uid,member.register,store]);
  const {feed,online,loading,error}=useFeed(session,true);
  const waiting=useLocalSales(session);
  const local=!online&&!loading&&!error;
  const templates=useBillTemplates(bid);
  const [billSize,setBillSize]=useBillFormat(session);
  const receiptTemplate=templates[billSize];
  const staffManufacturing=!!renderManufacturing&&!!business.advanced&&!!business.manufacturing&&canDo(member,'manufacturing');
  const [requested,setView]=useState<View>(()=>location.hash==='#/delivery'?'delivery':'sales');
  const allowSales=canDo(member,'sales');
  const allowQuotes=!!business.advanced&&canDo(member,'quotes');
  const allowCreateCustomer=canDo(member,'customers');
  const allowCustomers=!!business.advanced&&member.role==='cashier'&&allowCreateCustomer;
  const allowDelivery=!!delivery&&canDo(member,'delivery');
  const available:Record<View,boolean>={sales:allowSales,history:allowSales,quotes:allowQuotes,'quote-new':allowQuotes,customers:allowCustomers,manufacturing:staffManufacturing,delivery:allowDelivery};
  const view=available[requested]?requested:(Object.keys(available) as View[]).find(tab=>available[tab]);
  const quoting=view==='quote-new';
  useEffect(()=>{
    const openDelivery=()=>{if(allowDelivery&&location.hash==='#/delivery')setView('delivery');};
    window.addEventListener('hashchange',openDelivery);
    return ()=>window.removeEventListener('hashchange',openDelivery);
  },[allowDelivery]);
  const [directorySearch,setDirectorySearch]=useState('');
  const [addCustomerOpen,setAddCustomerOpen]=useState(false);
  const [lastQuote,setLastQuote]=useState<Quote>();
  const [customerList,setCustomerList]=useState<Customer[]>([]);
  const [customersReady,setCustomersReady]=useState(false);
  const [query,setQuery]=useState(''),[category,setCategory]=useState('');
  const [draft,setDraft]=useState<Draft|null>(null),[ready,setReady]=useState(false);
  const [method,setMethod]=useState<'cash'|'unpaid'>('cash'),[received,setReceived]=useState('');
  const [channel,setChannel]=useState<PaymentChannel>('cash');
  const [terminalAmount,setTerminalAmount]=useState<number>();
  const [selected,setSelected]=useState(''),[last,setLast]=useState<Sale>();
  const [receiptVersion,setReceiptVersion]=useState<string>();
  const search=useRef<HTMLInputElement>(null),finalizeButton=useRef<HTMLButtonElement>(null);
  const task=useTask();
  const lines=draft?.lines??[];
  const {total,subtotal,discounts}=priceBasket(lines,draft?.basketDiscount,draft?.basketDiscountBps);
  const lookup=query.trim().toLowerCase();
  const stocks=useMemo(()=>{
    const taken=takenLocally(waiting,store);
    return new Map(feed.stocks.map(row=>[row.id,{...row,quantity:row.quantity-(taken.get(row.id)??0)}]));
  },[feed.stocks,waiting,store]);
  const stock=(id:string)=>stocks.get(id);
  const salesView=business.salesView??'photo';
  const currentStore=feed.stores.find(s=>s.id===store)?.name??business.storeName;
  const categories=[...new Set(feed.products.filter(p=>p.active).map(p=>p.category).filter(Boolean))].sort();
  const products=useMemo(()=>{
   const searchWords=lookup.split(/\s+/).filter(Boolean);
   return feed.products.filter(product=>{
    const reference=productReference(product);
    const searchable=[product.name,reference,product.sku,product.barcode,product.category].join(' ').toLowerCase();
    return product.active&&(!category||product.category===category)&&searchWords.every(word=>searchable.includes(word));
  }).sort((first,second)=>Number((stock(second.id)?.quantity??0)>0)-Number((stock(first.id)?.quantity??0)>0)||nameOrder.compare(first.name,second.name));
  },[feed.products,stocks,lookup,category]);
  const visible=useShown(products,lookup+'|'+category);
  const localSales=useMemo(()=>waiting.map(localSaleOf).reverse(),[waiting]);
  const receipt=feed.sales.find(s=>s.id===selected)??localSales.find(s=>s.id===selected)??(last?.id===selected?last:undefined);
  const receivedFor=(sale:Sale)=>paidAmount(sale,feed.payments);
  const moneyOf=(amount:number)=>money(amount,business);
  const effectiveMethod=draft?.method??method;
  const customerInput=cleanCustomerName(draft?.customer??'');
  const activeChannel=draft?.method?draft.channel??'cash':channel;
  const byCard=view==='sales'&&effectiveMethod!=='unpaid'&&activeChannel==='card';
  // With a card, the amount field is the part the customer gives in cash.
  const amountText=draft?.method?((byCard?draft.cash??0:draft.received??0)/10**business.exponent).toFixed(business.exponent):received;
  const typedAmount=(()=>{const text=amountText.trim().replace(/[.,]$/,'');try{return text?parseMoney(text,business.exponent):0;}catch{return undefined;}})();
  const cardAmount=byCard&&typedAmount!==undefined?Math.max(0,total-typedAmount):0;
  const waitingForCard=cardAmount>0&&terminalAmount===cardAmount&&!draft?.method;
  const receivedMinor=(()=>{if(byCard)return total;try{return draft?.received??(received.trim()?parseMoney(received,business.exponent):(business.advanced?total:0));}catch{return 0;}})();
  const needsCustomer=effectiveMethod==='unpaid'||(business.advanced&&receivedMinor<total);
  const matches=customerInput?customerList.filter(row=>row.name.toLowerCase().includes(customerInput.toLowerCase())).slice(0,6):[];
  const existingCustomer=customerList.find(row=>row.name.toLowerCase()===customerInput.toLowerCase());
  useEffect(()=>{
    setCustomersReady(false);setCustomerList([]);
    if(!business.advanced||!(allowSales||allowQuotes||allowCustomers))return;
    return watchCustomers(db,bid,member.role==='owner'?'':store,rows=>{setCustomerList(rows);setCustomersReady(true);},()=>setCustomersReady(false));
  },[bid,store,member.role,business.advanced,allowSales,allowQuotes,allowCustomers]);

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
    printPage();
  },[printAfter,last?.id]);
  useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
      if(allowSales&&(e.key==='F2'||e.key==='F4')){
        e.preventDefault();
        setView('sales');
        requestAnimationFrame(()=> (e.key==='F2'?search:finalizeButton).current?.focus());
      }
      if(e.key==='Escape'){setSelected('');setQuery('');}
    };
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[allowSales]);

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
      if(!existing&&lines.length>=basketLineLimit)throw Error('A basket can hold up to '+basketLineLimit+' different items.');
      const quantity=(existing?.quantity??0)+1;
      if(quantity>999||quantity>(stock(product.id)?.quantity??0))throw Error('Available stock is below the requested quantity.');
      const line={product:product.id,quantity,price:product.price,version:product.version,
        itemDiscount:Math.min(existing?.itemDiscount??0,product.price*quantity),itemDiscountBps:existing?.itemDiscountBps};
      const next=[...lines.filter(l=>l.product!==product.id),line];
      await persist({...draft,id:draft?.id??crypto.randomUUID(),lines:next,
        basketDiscount:Math.min(draft?.basketDiscount??0,priceBasket(next).subtotal)});
      if(fromSearch){setQuery('');search.current?.focus();}
    });
  }
  function addBarcode(value:string){
    const scanned=value.trim().toLowerCase();
    const product=feed.products.find(row=>row.active&&(row.barcode.toLowerCase()===scanned||row.sku.toLowerCase()===scanned));
    if(product){add(product,true);return true;}
    return false;
  }
  useEffect(()=>{
    const scanned=(event:Event)=>{const value=(event as CustomEvent<string>).detail;if((view==='sales'||quoting)&&value)addBarcode(value);};
    window.addEventListener('ordo:barcode',scanned);
    return ()=>window.removeEventListener('ordo:barcode',scanned);
  });
  useScanToSearch(search,view==='sales'||quoting);
  useEffect(()=>{
    if(!lookup)return;
    // Wait for the code to finish, or a short barcode would match the start of a longer one.
    const timer=setTimeout(()=>addBarcode(lookup),80);
    return ()=>clearTimeout(timer);
  },[lookup]);
  function changeQuantity(productId:string,quantity:number){
    if(!draft||draft.method||task.busy||!Number.isInteger(quantity)||quantity<0)return;
    const current=lines.find(line=>line.product===productId);
    if(!current||quantity===current.quantity)return;
    if(quantity>current.quantity&&quantity>Math.min(999,stock(productId)?.quantity??0)){
      void task.run(async()=>{throw Error('Available stock is below the requested quantity.');});
      return;
    }
    const next=quantity===0?lines.filter(line=>line.product!==productId):
      lines.map(line=>line.product===productId?{...line,quantity,itemDiscount:Math.min(line.itemDiscount??0,line.price*quantity)}:line);
    void task.run(()=>persist(next.length?{...draft,lines:next,basketDiscount:Math.min(draft.basketDiscount??0,priceBasket(next).subtotal)}:null));
  }
  function changeDiscount(value:string,percent:boolean,product?:string){
    if(!draft||draft.method)return;
    void task.run(async()=>{
      let amount=0;
      if(value){
        if(percent&&!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(value))throw Error('Enter a discount between 0% and 100%.');
        amount=parseMoney(value,percent?2:business.exponent);
      }
      const next=product
        ? {...draft,lines:lines.map(line=>line.product===product?{...line,itemDiscount:percent?undefined:amount,itemDiscountBps:percent?amount:undefined}:line)}
        : {...draft,basketDiscount:percent?undefined:amount,basketDiscountBps:percent?amount:undefined};
      priceBasket(next.lines,next.basketDiscount,next.basketDiscountBps);
      await persist(next);
    });
  }
  async function finalize(){
    if(!draft||(!online&&!local))return;
    const customer=draft.customer?.trim()??'';
    const cardPayment=!draft.method&&byCard&&total>0;
    const given=cardPayment&&received.trim()?parseMoney(received,business.exponent):0;
    // Cash that covers everything leaves nothing to charge, so it is an ordinary cash sale.
    const charged=cardPayment&&given<total;
    const amount=charged?total:cardPayment?given:draft.received??(received.trim()&&(business.advanced||effectiveMethod==='cash')?parseMoney(received,business.exponent):(business.advanced?total:0));
    const saleMethod=draft.method??(total===0?'cash':business.advanced?(amount>=total?'cash':'deposit'):effectiveMethod);
    if((saleMethod==='unpaid'||saleMethod==='deposit')&&!sellsOnCredit(business)&&!draft.method)throw Error('Selling on credit is turned off. The payment must cover the total.');
    if((saleMethod==='unpaid'||saleMethod==='deposit')&&!customer)throw Error('Enter the customer name for this credit sale.');
    if(saleMethod==='cash'&&amount<total)throw Error('Cash received must cover the total.');
    const paymentChannel=draft.method?draft.channel:charged?'card':business.advanced&&!['cash','card'].includes(channel)&&amount>0?channel:undefined;
    if(paymentChannel&&paymentChannel!=='cash'&&amount>total)throw Error('The payment exceeds the current balance.');
    const basket=business.advanced&&!draft.method&&customer?await linkCustomer(draft):draft;
    const pending={...basket,customer:basket.customer?.trim()??'',method:saleMethod,received:amount,channel:paymentChannel,cash:draft.method?draft.cash:charged&&given?given:undefined};
    await persist(pending);
    try{
      const onDevice=()=>sellLocally(session,store,feed.products,pending,saleMethod,amount);
      // A till never waits for the database: a sale it refuses or cannot be reached for is kept here and synced later.
      const sale=local||serviceRefuses()?onDevice():
        await within(sellBasket(db,bid,user.uid,member.register,store,business.currency,pending,saleMethod,amount),8).catch(error=>{
          if(noteRefusal(error))return onDevice();
          throw error;
        });
      setLast(sale);
      setReceived('');setChannel('cash');setTerminalAmount(undefined);
      await persist(null);
      if(autoPrint)setPrintAfter(sale.id);
    }catch(e){
      if(e instanceof Error&&['Price or product changed. Re-add the item.','Insufficient current stock.','Check cash received.','Enter the customer name for an unpaid sale.','Enter the customer name for this credit sale.'].includes(e.message))
        await persist({...basket,method:undefined,received:undefined});
      throw e;
    }
  }
  async function linkCustomer(basket:Draft){
    if(!customerInput)throw Error('Enter a customer name.');
    if(basket.customerId)return basket;
    if(!customersReady)throw Error('Wait for the customer list to load.');
    if(!existingCustomer&&local)throw Error('A new customer needs a connection. Choose a saved customer.');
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
  const shown=view==='sales'||view==='history'?receipt??last:undefined;
  const versions=receipt?paymentRevisions(receipt,feed.payments):[];
  const revision=receiptVersion==='original'?undefined:versions.find(row=>row.id===receiptVersion)??versions[0];
  const printablePaid=shown?(receiptVersion==='original'?(shown.method==='unpaid'?0:Math.min(shown.total,shown.received)):revision?.cumulative??receivedFor(shown)):0;
  // Positive: cash to hand back. Negative: what the customer still has to pay.
  let change:number|undefined;
  const cashPayment=effectiveMethod!=='unpaid'&&(activeChannel==='cash'||byCard);
  if(cashPayment&&amountText.trim()&&typedAmount!==undefined)change=typedAmount-total;
  const cashBack=byCard&&cardAmount>0?{label:'Charge on the card',amount:cardAmount,style:' cash-back-card'}:
    {label:change!==undefined&&change<0?'Still to pay':'Cash back',amount:change===undefined?undefined:Math.abs(change),style:change===undefined?' cash-back-empty':change<0?' cash-back-short':''};
  const Content=embedded?'div':'main';
  const links=<>
      {allowSales&&<button className={view==='sales'||view==='history'?'selected':'flat'} onClick={()=>{setView('sales');setSelected('');task.clear();}}><Icon name="sales"/>{tr("Sales")}</button>}
      {allowDelivery&&<button className={view==='delivery'?'selected':'flat'} onClick={()=>setView('delivery')}><Icon name="delivery"/>{tr("Delivery")}</button>}
      {allowQuotes&&<button className={view==='quotes'||quoting?'selected':'flat'} onClick={()=>{setLastQuote(undefined);setView('quotes');}}><Icon name="quote"/>{tr("Quotes")}</button>}
      {staffManufacturing&&<button className={view==='manufacturing'?'selected':'flat'} onClick={()=>setView('manufacturing')}><Icon name="manufacturing"/>{tr("Manufacturing")}</button>}
      {allowCustomers&&<button className={view==='customers'?'selected':'flat'} onClick={()=>{task.clear();setView('customers');}}><Icon name="customers"/>{tr("Customers")}</button>}
      {!embedded&&<label>{tr("Language")}<select value={language()} onChange={e=>setLanguage(e.target.value==='fr'?'fr':'en')}><option value="en">English</option><option value="fr">Français</option></select></label>}
      {!embedded&&allowSales&&<><BillFormatSelect size={billSize} onChange={setBillSize}/><AutoPrintOption enabled={autoPrint} onChange={setAutoPrint}/></>}
      {!embedded&&<button className="logout" onClick={()=>void leave(session)}>{tr("Sign out")}</button>}
    </>;
  return <div className={embedded?'register embedded-register':'register'+(phone()?' native-phone':'')}>{!embedded&&<header className="row between wrap"><div className="row wrap"><MobileMenu>{links}</MobileMenu><Logo/><span className="muted">{currentStore}</span></div>
    <div className="row wrap"><TimeClock session={session} online={online}/><span>{tr('Register')} {member.register}</span><SyncButton session={session} online={online}/><Connectivity online={online} loading={loading}/></div></header>}
    {embedded&&<div className="embedded-top">{storePicker}<div className="embedded-tabs">{links}</div>{allowSales&&<button type="button" className="flat edit-item embedded-receipts" onClick={()=>quoting?setView('quotes'):openHistory()}><svg className="edit-item-border" aria-hidden="true"><rect/></svg><span>{tr(quoting?"All quotes":"Receipts")}</span></button>}</div>}
    {!embedded&&<aside className="rail" aria-label={tr("Register navigation")}>{links}</aside>}
    <Content className="register-content">
      {(error||task.message)&&<p className="error" role="alert">{tr(error||task.message)}</p>}
      {local&&view==='sales'&&<p className="local-note" role="status"><strong>{tr("Selling without a connection.")}</strong> {tr("Sales are saved on this device. Press Sync once you are back online.")}</p>}
      {allowDelivery&&<div hidden={view!=='delivery'}>{delivery}</div>}
      {!view?<p className="empty">{tr("No modules have been assigned to this account.")}</p>:
      view==='delivery'?null:view==='manufacturing'?renderManufacturing?.(feed.products,online,currentStore):view==='quotes'?<Quotes session={session} initial={lastQuote} online={online} onNew={()=>setView('quote-new')} onReceipt={sale=>{setLast(sale);openHistory(sale.id);}}/>:view==='customers'?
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
        </section>:view!=='history'?<>
        {!embedded&&<div className="row between title-line"><h1>{tr(quoting?"Create quote":"Checkout")}</h1>
          <button className="flat" onClick={()=>quoting?setView('quotes'):openHistory()}>{tr(quoting?"All quotes":"Receipts")}</button></div>}
        <div className="board">
            <section className="panel catalog"><h2>{tr("Items")}</h2><form className="row search-tools" onSubmit={e=>{
              e.preventDefault();
              const match=lookup&&(feed.products.find(p=>p.active&&(p.barcode.toLowerCase()===lookup||p.sku.toLowerCase()===lookup))??(products.length===1?products[0]:undefined));
              if(match)add(match,true);
            }}><input ref={search} aria-label={tr("Search catalog")} type="search" placeholder={tr("Search by name or barcode")} value={query} onChange={e=>setQuery(e.target.value)}/>
            <select aria-label={tr("Category")} value={category} onChange={e=>setCategory(e.target.value)}><option value="">{tr("All categories")}</option>{categories.map(x=><option key={x}>{x}</option>)}</select>
            {phone()?<button type="button" onClick={()=>phone()?.scanBarcode()}><Icon name="barcode"/> {tr("Scan barcode")}</button>:<Scanner onFound={addBarcode}/>}</form>
            <div className="body-rows">
              {products.length>0?<ul className={'catalog-grid catalog-'+salesView}>{visible.shown.map(product=>{
                const quantity=lines.find(line=>line.product===product.id)?.quantity??0;
                const available=stock(product.id)?.quantity??0;
                const canAdd=ready&&!task.busy&&!draft?.method&&quantity<Math.min(available,999)&&(quantity>0||lines.length<basketLineLimit);
                return <li key={product.id}><button type="button" className="catalog-item" disabled={!canAdd}
                  aria-label={(language()==='fr'?'Ajouter ':'Add ')+product.name} onClick={()=>add(product)}>
                  {salesView==='photo'&&<ItemImage className="catalog-thumb" src={product.image} alt={product.name}/>}
                  <strong>{product.name}</strong>{salesView!=='compact'&&product.category&&<small>{product.category}</small>}{salesView!=='compact'&&productReference(product)&&<small className="catalog-ref">{tr("Ref.")} {productReference(product)}</small>}
                  <span className="catalog-meta"><strong>{moneyOf(product.price)}</strong>
                    {(salesView!=='compact'||available<=quantity)&&<span className={available<=quantity?'warn':'muted'}>{available<=0?tr('Out of stock'):available<=quantity?tr('All in cart'):available+(language()==='fr'?' en stock':' in stock')}</span>}</span>
                  {(salesView!=='compact'||quantity>0)&&<span className="catalog-action">{quantity>0?quantity+(language()==='fr'?' dans le panier':' in cart'):available>0?tr('Add to cart'):tr('Unavailable')}{canAdd&&<span aria-hidden="true">+</span>}</span>}
                </button></li>;
              })}{visible.more&&<li aria-hidden="true" ref={node=>{visible.end.current=node;}}/>}</ul>:<p className="empty" role="status">{loading?tr("Loading items…"):tr("No matching items.")}</p>}
            </div>
            {lines.length>=basketLineLimit&&<p className="quiet">{tr("Cart limit reached. Remove a line to add a different item.")}</p>}
            </section>
          <div className="sale-side">
    <section className="panel checkout stack"><h2>{tr("Payment")}</h2><div className="row between"><span>{tr("Total")}</span><strong className="grand">{moneyOf(total)}</strong></div>
              {draft&&<DiscountField label={tr("Basket discount")} currency={business.currency} exponent={business.exponent}
                amount={draft.basketDiscount} rate={draft.basketDiscountBps} disabled={!!draft.method||task.busy} onApply={changeDiscount}/>}
              {subtotal>total&&<small>{tr("Subtotal before basket discount")} {moneyOf(subtotal)}</small>}
              {!business.advanced&&<label>{tr("Payment method")}<select disabled={!!draft?.method||task.busy} value={effectiveMethod==='unpaid'?'unpaid':activeChannel} onChange={e=>{setMethod(e.target.value==='unpaid'?'unpaid':'cash');setChannel(e.target.value==='card'?'card':'cash');}}><option value="cash">{tr("Cash")}</option><option value="card">{tr("Card")}</option>{sellsOnCredit(business)&&<option value="unpaid">{tr("On account")}</option>}</select></label>}
              {draft&&<label>{tr(needsCustomer?"Customer name (required)":"Customer name (optional)")}<input maxLength={120} value={draft.customer??''} disabled={!!draft.method||task.busy} onChange={e=>setDraft({...draft,customer:e.target.value,customerId:undefined})}/></label>}
              {draft&&business.advanced&&<>
                {!draft.customerId&&!draft.method&&matches.length>0&&<ul className="customer-matches" aria-label={tr("Matching customers")}>{matches.map(customer=><li key={customer.id}>
                  <button type="button" onClick={()=>setDraft({...draft,customer:customer.name,customerId:customer.id})}>{customer.name}</button>
                </li>)}</ul>}
                <label>{tr("Payment method")}<select value={activeChannel} disabled={!!draft.method||task.busy}
                  onChange={e=>setChannel(e.target.value as PaymentChannel)}>
                  {Object.entries(paymentChannels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
                </select></label>
              </>}
              {byCard&&draft&&(waitingForCard?<div className="card-terminal" role="status"><span className="card-terminal-dot" aria-hidden="true"/>
                <div><strong>{tr("Waiting for the card")}</strong><small>{tr("Type this amount on the terminal, then let the customer tap or insert the card.")}</small></div>
                <button type="button" onClick={()=>setTerminalAmount(undefined)}>{tr("Cancel")}</button></div>:
                <button type="button" className="card-terminal-start" disabled={!cardAmount||!!draft.method||task.busy} onClick={()=>setTerminalAmount(cardAmount)}>{tr("Start card payment")}</button>)}
              {(business.advanced||effectiveMethod==='cash')&&<><label>{tr(byCard?"Cash given by the customer (optional)":business.advanced?"Amount paid or proposed deposit":"Cash received")}<input inputMode="decimal" placeholder={byCard?(0).toFixed(business.exponent):(business.advanced?total:0).toString()==='0'?(0).toFixed(business.exponent):(total/10**business.exponent).toFixed(business.exponent)} disabled={!!draft?.method||task.busy} value={amountText} onChange={e=>setReceived(e.target.value)}/></label>
              {cashPayment&&!quoting&&<div className={'cash-back'+cashBack.style} aria-live="polite">
                <span>{tr(cashBack.label)}</span><strong>{cashBack.amount===undefined?'—':moneyOf(cashBack.amount)}</strong></div>}</>}
              <div className="row wrap checkout-actions">
                {allowSales&&!quoting&&<button ref={finalizeButton} className="primary" disabled={!draft||(!online&&!local)||task.busy||!ready} onClick={()=>void task.run(finalize)}>{tr(draft?.method?'Retry checkout':waitingForCard?'Card accepted, finalize':'Finalize sale')}</button>}
                {allowQuotes&&<button className={quoting?'primary':undefined} disabled={!draft||!customerInput||!online||task.busy||!!draft.method} onClick={()=>void task.run(quote)}>{tr("Create quote")}</button>}
              </div>
            </section>
            {last&&!quoting&&<div className="panel row between wrap sale-complete"><p className="ok" role="status">{tr(waiting.some(row=>row.basket.id===last.id)?'Sale saved on this device':'Sale recorded')} · {refLabel(last.id)}</p>
              {last.method==='cash'&&last.received>last.total&&<div className="cash-back"><span>{tr("Cash back")}</span><strong>{moneyOf(last.received-last.total)}</strong></div>}<div className="row wrap"><button onClick={()=>openHistory(last.id)}>{tr("Open receipt")}</button><button onClick={printPage}>{tr("Print receipt")}</button></div></div>}
              <section className="panel basket"><div className="row between"><h2>{tr("Cart")}</h2><small aria-live="polite">{lines.reduce((sum,line)=>sum+line.quantity,0)} {tr('items')}</small></div>
                {lines.length===0?<p className="empty">{tr("Choose an item from the list or scan its barcode.")}</p>:
                  <div className="lines">{/* Newest first here; the receipt keeps the order of the sale. */lines.map((line,index)=>{
                    const name=feed.products.find(product=>product.id===line.product)?.name??line.product;
                    const locked=task.busy||!!draft?.method;
                    const max=Math.min(999,stock(line.product)?.quantity??0);
                    return <div className="row between wrap basket-line" key={line.product}>
                      <div><strong>{name}</strong><br/><small>{moneyOf(line.price)} {tr('each')}</small></div>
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
                      <DiscountField label={tr("Item discount")+' · '+name} currency={business.currency} exponent={business.exponent}
                        amount={line.itemDiscount} rate={line.itemDiscountBps} disabled={locked}
                        onApply={(value,percent)=>changeDiscount(value,percent,line.product)}/>
                        <strong>{moneyOf(discountedLineTotal({...line,discount:discounts[index]}))}</strong>
                        <button aria-label={tr('Remove')+' '+name} disabled={locked} onClick={()=>changeQuantity(line.product,0)}>{tr("Remove")}</button>
                      </div>

                    </div>;
                  }).reverse()}</div>}
              </section>
          </div>
        </div>
      </>:<section className="workspace stack"><h1>{tr("Receipts")}</h1>{receipt?
        <div className="panel stack"><button className="flat row" onClick={()=>openHistory()}><Icon name="back"/> {tr("All receipts")}</button>
          <Receipt sale={receipt} amountPaid={printablePaid} revision={revision} session={session} storeName={feed.stores.find(s=>s.id===receipt.store)?.name??business.storeName} size={billSize} template={receiptTemplate}/>
          <div className="print-receipt-controls"><BillFormatSelect size={billSize} onChange={setBillSize}/><button onClick={printPage}>{tr("Print receipt")}</button>
          {allowSales&&!business.advanced&&!versions.length&&receivedFor(receipt)<receipt.total&&<button className="primary" disabled={!online||task.busy} onClick={()=>{
            if(window.confirm('Record '+moneyOf(receipt.total-receivedFor(receipt))+' in cash for this receipt?'))void task.run(()=>collectCash(db,bid,receipt,user.uid));
          }}>{tr("Record cash payment")}</button>}</div>
          {(business.advanced||versions.length>0)&&allowSales&&!waiting.some(row=>row.basket.id===receipt.id)&&<BalancePayment key={receipt.id} session={session} sale={receipt} paid={receivedFor(receipt)} online={online} versions={versions} selected={receiptVersion} onSelect={setReceiptVersion}/>}
        </div>:<div className="panel lines">{feed.sales.length+localSales.length?[...localSales,...feed.sales.filter(s=>!waiting.some(row=>row.basket.id===s.id))].map(s=><button className="list-button" key={s.id} onClick={()=>openHistory(s.id)}>
          <span>{s.customer||s.name}<br/><small>{waiting.some(row=>row.basket.id===s.id)&&<><b className="warn">{tr('Not synced yet')}</b> · </>}{refLabel(s.id)} · {time(s.createdAt,business)} · {tr(receivedFor(s)>=s.total?"Paid":receivedFor(s)>0?"Partially paid":"Unpaid")}</small></span><strong>{moneyOf(s.total)}</strong></button>):<p className="empty">{tr("No receipts yet.")}</p>}</div>}</section>}
      {shown&&<div className="receipt"><Receipt sale={shown} amountPaid={printablePaid} revision={revision} session={session} storeName={feed.stores.find(s=>s.id===shown.store)?.name??business.storeName} size={billSize} template={receiptTemplate}/></div>}
    </Content></div>;
}

export function Receipt({sale,amountPaid,revision,session,storeName,size,template}:{
  sale:Sale;amountPaid:number;revision?:Payment;session:Session;storeName:string;size?:BillSize;template?:BillTemplate;
}){
  const b=session.business;
  const resolvedSize=size??(b.receiptWidth==='58'?'small':b.receiptWidth==='80'?'medium':'large');
  return <ReceiptDocument sale={sale} amountPaid={amountPaid} revision={revision} session={session} storeName={storeName} size={resolvedSize} template={template}/>;
}
