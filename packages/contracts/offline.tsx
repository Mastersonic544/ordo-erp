import {useEffect,useState,useSyncExternalStore} from 'react';
import {clearIndexedDbPersistence,terminate} from 'firebase/firestore';
import {signOut} from 'firebase/auth';
import {tr} from './language';
import {noteRefusal,priceBasket,sellBasket,serviceAnswers,within,type Basket,type Product,type Sale,type SaleLine,type SaleMethod} from './model';
import {Timestamp} from 'firebase/firestore';
import {splitVat} from './vat';
import {auth,db,explain,Icon,type Session} from './ui';

// A sale made without a connection waits here until the cashier presses Sync.
export type LocalSale={basket:Basket;method:SaleMethod;received:number;register:string;store:string;at:number;sale:Omit<Sale,'createdAt'>;error?:string};
const keyFor=(bid:string,uid:string)=>JSON.stringify(['ordo-local-sales',auth.app.options.projectId,bid,uid]);
const cache=new Map<string,{text:string|null;rows:LocalSale[]}>();
function read(key:string):LocalSale[]{
  const text=localStorage.getItem(key),known=cache.get(key);
  if(known&&known.text===text)return known.rows;
  const rows=JSON.parse(text??'[]') as LocalSale[];
  cache.set(key,{text,rows});
  return rows;
}
const listeners=new Set<()=>void>();
function write(key:string,change:(rows:LocalSale[])=>LocalSale[]){
  // Read again first: another tab may have added a sale.
  localStorage.setItem(key,JSON.stringify(change(read(key))));
  listeners.forEach(tell=>tell());
}
function subscribe(tell:()=>void){
  listeners.add(tell);window.addEventListener('storage',tell);
  return ()=>{listeners.delete(tell);window.removeEventListener('storage',tell);};
}
export function useLocalSales({bid,user}:Session){
  const key=keyFor(bid,user.uid);
  return useSyncExternalStore(subscribe,()=>read(key));
}
export const localSaleOf=(row:LocalSale)=>({...row.sale,createdAt:Timestamp.fromMillis(row.at)}) as Sale;
// What the waiting sales already took from the stock last seen online.
export function takenLocally(rows:LocalSale[],store:string){
  const taken=new Map<string,number>();
  for(const row of rows)if(row.store===store)for(const line of row.basket.lines)taken.set(line.product,(taken.get(line.product)??0)+line.quantity);
  return taken;
}
export function sellLocally(session:Session,store:string,products:Product[],basket:Basket,method:SaleMethod,received:number):Sale{
  const {bid,user,member,business}=session;
  const {total,discounts}=priceBasket(basket.lines,basket.basketDiscount,basket.basketDiscountBps);
  const lines=basket.lines.map((line,index):SaleLine=>{
    const product=products.find(row=>row.id===line.product);
    if(!product)throw Error('Price or product changed. Re-add the item.');
    const discount=discounts[index],rate=product.vatRateBps;
    return {product:line.product,name:product.name,quantity:line.quantity,price:line.price,productVersion:line.version,low:false,
      ...(discount?{discount}:{}),...(rate===undefined?{}:{vatRateBps:rate,vatAmount:splitVat(line.price*line.quantity-discount,'taxIncluded',rate).vat})};
  });
  const {name,quantity,price,productVersion,product}=lines[0];
  const row:LocalSale={basket:JSON.parse(JSON.stringify(basket)),method,received,register:member.register,store,at:Date.now(),
    sale:{id:basket.id,lines,product,name,quantity,price,productVersion,low:false,total,actor:user.uid,register:member.register,store,currency:business.currency,
      method,received,customer:basket.customer??'',...(basket.customerId?{customerId:basket.customerId,customerPhone:basket.customerPhone??''}:{}),
      ...(basket.channel&&basket.channel!=='cash'?{channel:basket.channel}:{}),...(basket.cash?{cash:basket.cash}:{})}};
  try{write(keyFor(bid,user.uid),rows=>rows.some(old=>old.basket.id===basket.id)?rows:[...rows,row]);}
  catch{throw Error('This sale could not be saved on the device. Free some space and try again.');}
  return localSaleOf(row);
}
// Leaves nothing readable behind on a shared computer. Waiting sales stay until their cashier signs in again.
export async function leave({bid,user}:Session){
  const waiting=read(keyFor(bid,user.uid)).length;
  if(waiting&&!window.confirm(waiting+' '+tr('sales are only on this device. They stay here until you sign in again and sync. Sign out anyway?')))return;
  await signOut(auth);
  await terminate(db).then(()=>clearIndexedDbPersistence(db)).catch(()=>{});
  location.reload();
}
const longWait=8*3600_000;
export const waitedLong=(rows:LocalSale[],now=Date.now())=>rows.length>0&&now-rows[0].at>longWait;
export function SyncButton({session,online}:{session:Session;online:boolean}){
  const rows=useLocalSales(session);
  const [progress,setProgress]=useState<{done:number;total:number}>();
  const [note,setNote]=useState('');
  useEffect(()=>{
    if(!note)return;
    const timer=setTimeout(()=>setNote(''),6000);
    return ()=>clearTimeout(timer);
  },[note]);
  async function sync(){
    const key=keyFor(session.bid,session.user.uid),queue=[...rows];
    let failed=0,message='';
    setNote('');setProgress({done:0,total:queue.length});
    for(const [index,row] of queue.entries()){
      try{
        await within(sellBasket(db,session.bid,session.user.uid,row.register,row.store,row.sale.currency,row.basket,row.method,row.received,new Date(row.at)),20);
        serviceAnswers();
        write(key,old=>old.filter(item=>item.basket.id!==row.basket.id));
      }catch(error){
        failed++;message=explain(error);
        write(key,old=>old.map(item=>item.basket.id===row.basket.id?{...item,error:message}:item));
        // Without a connection the rest would fail the same way.
        if(noteRefusal(error)||!navigator.onLine||message==='Connection lost. Reconnect and retry.')break;
      }
      setProgress({done:index+1,total:queue.length});
    }
    setProgress(undefined);
    setNote(failed?tr('Some sales did not sync:')+' '+tr(message):tr('Sales synced:')+' '+queue.length);
  }
  if(!rows.length&&!note)return null;
  return <span className="sync" title={note||undefined}>
    {progress?<span className="sync-progress" role="progressbar" aria-label={tr('Syncing sales')} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
        <span style={{width:progress.done/progress.total*100+'%'}}/><b>{progress.done}/{progress.total}</b></span>:
      rows.length>0&&<button type="button" className={'sync-button'+(online?' ready':'')} disabled={!online} onClick={()=>void sync()}
        title={tr(online?'Send the sales saved on this device':'These sales are saved on this device. Sync them once you are back online.')}>
        <Icon name="sync"/>{tr('Sync')} <b>{rows.length}</b></button>}
    {note&&<span className="sync-note" role="status">{note}</span>}
  </span>;
}
