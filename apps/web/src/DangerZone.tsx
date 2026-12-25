import {useState} from 'react';
import {resetStock,stockSnapshot} from '../../../packages/contracts/inventory';
import {tr} from '../../../packages/contracts/language';
import {db,useTask,type Session} from '../../../packages/contracts/ui';
import {saveCsv,stockCsv} from './StockExport';

export function DangerZone({session,stores,online}:{session:Session;stores:{id:string;name:string}[];online:boolean}){
  const {bid,business,user}=session;
  const [open,setOpen]=useState(false),[typed,setTyped]=useState(''),[progress,setProgress]=useState(''),[notice,setNotice]=useState('');
  const task=useTask();
  async function reset(){
    setNotice('');setProgress(tr('Saving a backup…'));
    try{
      const stock=await stockSnapshot(db,bid,stores.map(store=>store.id));
      const day=new Date().toISOString().slice(0,10);
      for(const store of stores){
        const rows=stock.stocks.get(store.id)!,held=new Set(rows.map(row=>row.id));
        // The main file lists every item, so one import brings the whole catalogue back.
        const products=store.id==='main'?stock.products:stock.products.filter(product=>held.has(product.id));
        if(products.length)saveCsv('ordo-backup-'+day+'-'+(store.name.replace(/[^\p{L}\p{N}]+/gu,'-')||store.id)+'.csv',await stockCsv(products,rows,stock.suppliers,bid,business.exponent));
      }
      await resetStock(db,bid,user.uid,stock,(done,total)=>setProgress(tr('Deleting items')+' '+done+'/'+total));
      setOpen(false);setTyped('');setNotice(tr('Stock deleted.')+' '+stock.products.length);
    }finally{setProgress('');}
  }
  return <section className="panel module-card danger-zone"><h2>{tr('Danger zone')}</h2>
    <p><strong>{tr('Delete all stock')}</strong></p>
    <p className="quiet">{tr('Removes every item, quantity, barcode and reference in all stores. Sales, receipts, customers, finances, suppliers and raw materials stay. A CSV backup is downloaded first, without the item images.')}</p>
    {notice&&<p role="status" className="ok">{notice}</p>}
    {task.message&&<p role="alert" className="error">{tr(task.message)} {tr('Nothing else will be deleted until you try again.')}</p>}
    {!open?<div className="module-actions"><button type="button" className="danger" disabled={!online} onClick={()=>{setOpen(true);setNotice('');task.clear();}}>{tr('Delete all stock')}</button></div>:
    <form className="stack" onSubmit={event=>{event.preventDefault();if(typed.trim()===business.name.trim())void task.run(reset);}}>
      <label>{tr('This cannot be undone. Type the business name to confirm:')} {business.name}
        <input value={typed} autoComplete="off" autoFocus disabled={task.busy} onChange={event=>setTyped(event.target.value)}/></label>
      {progress&&<p role="status">{progress}</p>}
      <div className="module-actions"><button type="button" disabled={task.busy} onClick={()=>{setOpen(false);setTyped('');}}>{tr('Cancel')}</button>
        <button className="danger-fill" disabled={!online||task.busy||typed.trim()!==business.name.trim()}>{tr('Delete all stock')}</button></div>
    </form>}
  </section>;
}
