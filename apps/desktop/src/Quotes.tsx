import {useEffect,useState} from 'react';
import {onSnapshot} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {canDo,discountedLineTotal,items,money,parseMoney,paymentChannels,storeDoc,type PaymentChannel,type Sale} from '../../../packages/contracts/model';
import {convertQuote,type Quote} from '../../../packages/contracts/quotes';
import {deliverPdf} from '../../../packages/contracts/pdfDelivery';
import {db,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';

export function Quotes({session,initial,onReceipt,online,onNew}:{session:Session;initial?:Quote;onReceipt:(sale:Sale)=>void;online:boolean;onNew?:()=>void}){
  const [quotes,setQuotes]=useState<Quote[]>([]);
  const [selected,setSelected]=useState(initial?.id??'');
  const [error,setError]=useState('');
  const [converting,setConverting]=useState(false);
  const [existing,setExisting]=useState<Sale>();
  const task=useTask();
  const {business,bid,user,member}=session;
  useEffect(()=>onSnapshot(items(db,bid,'quotes',member.role==='cashier'?user.uid:undefined),snapshot=>{
    setQuotes(snapshot.docs.map(d=>({id:d.id,...d.data()} as Quote)));
  },()=>setError('Quotes could not be loaded.')),[bid,user.uid,member.role]);
  const quote=quotes.find(row=>row.id===selected)??(initial?.id===selected?initial:undefined);
  const canConvert=canDo(member,'sales')&&canDo(member,'quotes');
  useEffect(()=>{
    setExisting(undefined);setConverting(false);
    if(!selected||!canConvert)return;
    return onSnapshot(storeDoc(db,bid,'sales',selected),snapshot=>{
      const sale=snapshot.data() as Sale|undefined;
      if(sale?.quoteId===selected)setExisting({...sale,id:selected});
    },()=>{});
  },[bid,selected,canConvert]);
  const format=(amount:number)=>money(amount,business);
  const filename=quote?'devis-'+refLabel(quote.id)+'.pdf':'';
  const summary=quote?[
    business.name+' · '+tr("Quote")+' '+refLabel(quote.id),quote.customer,
    ...quote.lines.map(line=>line.quantity+' × '+line.name+' · '+format(discountedLineTotal(line))),
    tr("Total")+' '+format(quote.total),tr("Proposed deposit")+' '+format(quote.proposedDeposit),
  ].join('\n'):'';

  async function pdf(current:Quote) {
    const {jsPDF}=await import('jspdf');
    const canvas=document.createElement('canvas');
    canvas.width=1240;canvas.height=1754;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('The PDF could not be created.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#111715';
    let y=110;
    if(business.receiptLogo){
      const picture=new Image();picture.src=business.receiptLogo;await picture.decode();
      const scale=Math.min(210/picture.width,110/picture.height);
      ctx.drawImage(picture,90,70,picture.width*scale,picture.height*scale);y=220;
    }
    const line=(value:string,size=28,bold=false)=>{
      ctx.font=(bold?'600 ':'')+size+'px Segoe UI, Arial, sans-serif';
      ctx.fillText(value,90,y,1060);
      y+=size+19;
    };
    line(business.name,48,true);
    line(tr("Quote")+' '+refLabel(current.id),38,true);
    line(time(current.createdAt,business));
    line(tr("Customer")+' · '+current.customer);
    if(current.customerPhone)line(current.customerPhone);
    y+=45;
    ctx.fillStyle='#edf5f2';ctx.fillRect(90,y-36,1060,58);
    ctx.fillStyle='#111715';ctx.font='600 23px Segoe UI, Arial, sans-serif';
    for(const [label,x] of [[tr("Item"),106],[tr("Qty"),705],[tr("Unit price"),800],[tr("Amount"),1010]] as const)ctx.fillText(label,x,y);
    y+=68;
    current.lines.forEach(item=>{
      ctx.font='27px Segoe UI, Arial, sans-serif';
      ctx.fillText(item.name,106,y,570);ctx.fillText(String(item.quantity),705,y,85);
      ctx.fillText(format(item.price),800,y,162);
      ctx.textAlign='right';ctx.fillText(format(discountedLineTotal(item)),1134,y,170);ctx.textAlign='left';
      ctx.strokeStyle='#dce3e0';ctx.beginPath();ctx.moveTo(90,y+15);ctx.lineTo(1150,y+15);ctx.stroke();
      y+=55;
    });
    y+=35;
    const reduction=current.lines.reduce((sum,item)=>sum+item.price*item.quantity,0)-current.total;
    if(reduction)line(tr("Discount")+' · −'+format(reduction));
    line(tr("Total")+' · '+format(current.total),36,true);
    line(tr("Proposed deposit")+' · '+format(current.proposedDeposit));
    line(tr("Quote only. No payment recorded."),24);
    const pdfDocument=new jsPDF();
    pdfDocument.addImage(canvas.toDataURL('image/jpeg',0.9),'JPEG',0,0,210,297);
    return pdfDocument;
  }

  function share(){
    if(!quote)return;
    void task.run(async()=>deliverPdf(await pdf(quote),filename,'share'));
  }

  return <section className="workspace stack">
    <div className="row between"><h1>{tr("Quotes")}</h1>{onNew&&<button className="primary" onClick={onNew}>{tr("Create quote")}</button>}</div>
    {(error||task.message)&&<p className="error" role="alert">{tr(error||task.message)}</p>}
    {quote?<div className="panel stack">
      <button className="flat" onClick={()=>setSelected('')}>{tr("All quotes")}</button>
      <article className="sales-document stack">
        <header className="document-header">
          <div>{business.receiptLogo&&<img className="receipt-logo" src={business.receiptLogo} alt=""/>}<h2>{business.name}</h2></div>
          <div><strong>{tr("Quote")} {refLabel(quote.id)}</strong><p className="quiet">{time(quote.createdAt,business)}</p></div>
        </header>
        <p className="document-customer"><strong>{tr("Customer")}</strong> {quote.customer}{quote.customerPhone?' · '+quote.customerPhone:''}</p>
        <table className="table"><thead><tr><th>{tr("Item")}</th><th className="number">{tr("Qty")}</th><th className="number">{tr("Unit price")}</th><th className="number">{tr("Amount")}</th></tr></thead>
          <tbody>{quote.lines.map((line,index)=><tr key={index}><td>{line.name}</td><td className="number">{line.quantity}</td><td className="number">{format(line.price)}</td><td className="number">{format(discountedLineTotal(line))}</td></tr>)}</tbody></table>
        <dl className="detail document-totals">
          {quote.lines.some(item=>item.discount)&&<><dt>{tr("Discount")}</dt><dd>−{format(quote.lines.reduce((sum,item)=>sum+(item.discount??0),0))}</dd></>}
          <dt>{tr("Total")}</dt><dd><strong>{format(quote.total)}</strong></dd><dt>{tr("Proposed deposit")}</dt><dd>{format(quote.proposedDeposit)}</dd></dl>
        <p className="quiet">{tr(existing?"Converted to a receipt.":"Quote only. No payment recorded.")}</p>
      </article>
      {canConvert&&<div className="stack">
        {existing?<button className="primary" onClick={()=>onReceipt(existing)}>{tr("Open receipt")}</button>:
          <button className="primary" disabled={!online||task.busy} aria-expanded={converting} onClick={()=>setConverting(!converting)}>{tr("Convert to receipt")}</button>}
        {converting&&!existing&&<form className="stack" onSubmit={event=>{
          event.preventDefault();
          const data=new FormData(event.currentTarget);
          void task.run(async()=>{
            const received=parseMoney(String(data.get('received')||'0'),business.exponent);
            const sale=await convertQuote(db,bid,user.uid,member.register,quote,received,String(data.get('channel')) as PaymentChannel);
            onReceipt(sale);
          });
        }}>
          <p className="quiet">{tr("Enter the amount actually received. Confirming deducts the items from stock.")}</p>
          <label>{tr("Amount received")}<input name="received" inputMode="decimal" defaultValue="0" required/></label>
          <label>{tr("Payment method")}<select name="channel">{Object.entries(paymentChannels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
          <button className="primary" disabled={!online||task.busy}>{tr("Confirm and open receipt")}</button>
        </form>}
      </div>}
      <div className="row wrap">
        <button type="button" disabled={task.busy} onClick={()=>void task.run(async()=>{
          await deliverPdf(await pdf(quote),filename,'save');
        })}>{tr("Save PDF")}</button>
        <button type="button" disabled={task.busy} onClick={share}>{tr("Share quote")}</button>
        <a href={'mailto:?subject='+encodeURIComponent(tr("Quote")+' '+refLabel(quote.id))+'&body='+encodeURIComponent(summary)}>{tr("Send by email")}</a>
      </div>
    </div>:<div className="card-grid quote-grid">{quotes.length?quotes.map(item=><button className="panel quote-card" key={item.id} onClick={()=>setSelected(item.id)}>
      <span className="row between"><small>{refLabel(item.id)}</small><small>{time(item.createdAt,business)}</small></span>
      <strong>{item.customer}</strong><small className="quote-items">{item.lines.map(line=>line.quantity+' × '+line.name).join(', ')}</small>
      <strong className="quote-total">{format(item.total)}</strong>
    </button>):<p className="empty">{tr("No quotes yet.")}</p>}</div>}
  </section>;
}
