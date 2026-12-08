import {useEffect,useState} from 'react';
import {onSnapshot} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {items,money} from '../../../packages/contracts/model';
import {type Quote} from '../../../packages/contracts/quotes';
import {db,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';

export function Quotes({session,initial}:{session:Session;initial?:Quote}){
  const [quotes,setQuotes]=useState<Quote[]>([]);
  const [selected,setSelected]=useState(initial?.id??'');
  const [error,setError]=useState('');
  const [copied,setCopied]=useState(false);
  const task=useTask();
  const {business,bid,user,member}=session;
  useEffect(()=>onSnapshot(items(db,bid,'quotes',member.role==='cashier'?user.uid:undefined),snapshot=>{
    setQuotes(snapshot.docs.map(d=>({id:d.id,...d.data()} as Quote)));
  },()=>setError('Quotes could not be loaded.')),[bid,user.uid,member.role]);
  const quote=quotes.find(row=>row.id===selected)??(initial?.id===selected?initial:undefined);
  const format=(amount:number)=>money(amount,business);
  const filename=quote?'devis-'+refLabel(quote.id)+'.pdf':'';
  const summary=quote?[
    business.name+' · '+tr("Quote")+' '+refLabel(quote.id),quote.customer,
    ...quote.lines.map(line=>line.quantity+' × '+line.name+' · '+format(line.price*line.quantity)),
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
    y+=35;
    current.lines.forEach(item=>line(item.quantity+' × '+item.name+' · '+format(item.price*item.quantity),27));
    y+=35;
    line(tr("Total")+' · '+format(current.total),36,true);
    line(tr("Proposed deposit")+' · '+format(current.proposedDeposit));
    line(tr("Quote only. No payment recorded."),24);
    const pdfDocument=new jsPDF();
    pdfDocument.addImage(canvas.toDataURL('image/jpeg',0.9),'JPEG',0,0,210,297);
    return pdfDocument;
  }

  function share(){
    if(!quote)return;
    void task.run(async()=>{
      if(navigator.share){
        try{await navigator.share({title:tr("Quote")+' '+refLabel(quote.id),text:summary});return;}
        catch(e){if(e instanceof DOMException&&e.name==='AbortError')return;}
      }
      await navigator.clipboard.writeText(summary);
      setCopied(true);
    });
  }

  return <section className="workspace stack">
    <h1>{tr("Quotes")}</h1>
    {(error||task.message)&&<p className="error" role="alert">{tr(error||task.message)}</p>}
    {quote?<div className="panel stack">
      <button className="flat" onClick={()=>{setSelected('');setCopied(false);}}>{tr("All quotes")}</button>
      <article className="stack">
        <div>{business.receiptLogo&&<img className="receipt-logo" src={business.receiptLogo} alt=""/>}<h2>{business.name}</h2>
          <p>{tr("Quote")} {refLabel(quote.id)} · {time(quote.createdAt,business)}</p>
          <p>{quote.customer}{quote.customerPhone?' · '+quote.customerPhone:''}</p>
        </div>
        <div className="lines">{quote.lines.map((line,index)=><div className="row between head" key={index}><span>{line.quantity} × {line.name}</span><strong>{format(line.price*line.quantity)}</strong></div>)}</div>
        <dl className="detail"><dt>{tr("Total")}</dt><dd>{format(quote.total)}</dd><dt>{tr("Proposed deposit")}</dt><dd>{format(quote.proposedDeposit)}</dd></dl>
        <p className="quiet">{tr("Quote only. No payment recorded.")}</p>
      </article>
      <div className="row wrap">
        <button type="button" disabled={task.busy} onClick={()=>void task.run(async()=>{
          const output=await pdf(quote);
          const bridge=(window as Window&{OrdoPhone?:{savePdf:(data:string,name:string)=>void}}).OrdoPhone;
          if(bridge)bridge.savePdf(output.output('datauristring').split(',')[1],filename);
          else output.save(filename);
        })}>{tr("Save PDF")}</button>
        <button type="button" disabled={task.busy} onClick={share}>{tr("Share quote")}</button>
        <a href={'mailto:?subject='+encodeURIComponent(tr("Quote")+' '+refLabel(quote.id))+'&body='+encodeURIComponent(summary)}>{tr("Send by email")}</a>
        {copied&&<small role="status">{tr("Quote copied.")}</small>}
      </div>
    </div>:<div className="lines">{quotes.length?quotes.map(item=><button className="list-button" key={item.id} onClick={()=>{setSelected(item.id);setCopied(false);}}>
      <span><strong>{item.customer}</strong><br/><small>{refLabel(item.id)} · {time(item.createdAt,business)}</small></span>
      <strong>{format(item.total)}</strong>
    </button>):<p className="empty">{tr("No quotes yet.")}</p>}</div>}
  </section>;
}
