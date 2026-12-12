import {useState} from 'react';
import {addBalancePayment,money,parseMoney,paymentChannels,type Payment,type PaymentChannel,type Sale} from '../../../packages/contracts/model';
import {db,time,useTask,type Session} from '../../../packages/contracts/ui';
import {tr} from '../../../packages/contracts/language';

export function BalancePayment({session,sale,paid,online,versions,selected,onSelect}:{
  session:Session;sale:Sale;paid:number;online:boolean;versions:Payment[];
  selected?:string;onSelect:(id:string|undefined)=>void;
}){
  const [open,setOpen]=useState(false);
  const [amount,setAmount]=useState('');
  const [method,setMethod]=useState<PaymentChannel>('cash');
  const [reference,setReference]=useState(()=>crypto.randomUUID());
  const task=useTask();
  const {business,bid,user}=session;
  const due=sale.total-paid;
  let tendered=0;
  try{tendered=parseMoney(amount,business.exponent);}catch{/* Input may still be incomplete. */}
  const applied=Math.min(due,tendered);
  return <div className="stack">
    {versions.length>0&&<label>{tr("Receipt version")}<select value={selected??'latest'} onChange={e=>onSelect(e.target.value==='latest'?undefined:e.target.value)}>
      <option value="latest">{tr("Latest receipt")}</option><option value="original">{tr("Original receipt")}</option>
      {versions.map(row=><option key={row.id} value={row.id}>{row.sequence} · {time(row.createdAt,business)} · {money(row.amount,business)}</option>)}
    </select></label>}
    {due>0&&<button type="button" className="primary" disabled={!online} onClick={()=>setOpen(!open)}>{tr("Edit payment")}</button>}
    {open&&due>0&&<form className="stack" onSubmit={e=>{
      e.preventDefault();
      void task.run(async()=>{
        await addBalancePayment(db,bid,sale,user.uid,parseMoney(amount,business.exponent),method,reference);
        onSelect(undefined);setReference(crypto.randomUUID());setAmount('');setOpen(false);
      });
    }}>
      <label>{tr("Payment method")}<select value={method} onChange={e=>setMethod(e.target.value as PaymentChannel)}>
        {Object.entries(paymentChannels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>{tr("Amount received")}<input value={amount} inputMode="decimal" required onChange={e=>setAmount(e.target.value)}/></label>
      <dl className="detail">
        <dt>{tr("Applied to balance")}</dt><dd>{money(applied,business)}</dd>
        <dt>{tr("Balance due")}</dt><dd>{money(due-applied,business)}</dd>
        <dt>{tr("Change")}</dt><dd>{money(method==='cash'?Math.max(0,tendered-due):0,business)}</dd>
      </dl>
      {method!=='cash'&&tendered>due&&<p className="error" role="alert">{tr("The payment exceeds the current balance.")}</p>}
      {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
      <button disabled={!online||task.busy||tendered<=0||(method!=='cash'&&tendered>due)}>{tr("Save payment")}</button>
    </form>}
  </div>;
}
