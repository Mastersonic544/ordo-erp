import {useEffect,useState} from 'react';
import {collection,onSnapshot,query,runTransaction,serverTimestamp,where,type Timestamp} from 'firebase/firestore';
import {money,parseMoney,paymentChannels,saleLines,storeDoc,type Business,type Payment,type Sale} from '../../../packages/contracts/model';
import type {Customer,CustomerDetails} from '../../../packages/contracts/customers';
import {db,Icon,refLabel,time,useTask,type Session} from '../../../packages/contracts/ui';
import {tr} from '../../../packages/contracts/language';

const issuerLabels={activity:'Activité',address:'Adresse complète',city:'Ville',bank:'CCB / RIB',fiscalId:'Matricule fiscal',phone:'Téléphone',email:'E-mail'} as const;
type Issuer=Record<keyof typeof issuerLabels,string>;
type InvoiceLine={quantity:number;description:string;net:number;vat:number};
type Invoice={
  id:string;month:string;store:string;customerId:string;customer:string;address:string;fiscalId:string;
  issuer:Issuer;name:string;logo:string;lines:InvoiceLine[];sourceIds:string[];number:number;fodec:number;stamp:number;createdAt?:Timestamp;
};
const day=(stamp:Date,timezone:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:timezone}).format(stamp);
const columns=['Qté','Désignation','PU HTVA','Total HTVA'];
const issuerRef=(bid:string)=>storeDoc(db,bid,'issuerSettings','current');

export function InvoiceSettings({session,online}:{session:Session;online:boolean}){
  const [data,setData]=useState<Issuer>();
  const [ready,setReady]=useState(false);
  const [saved,setSaved]=useState(false);
  const task=useTask();
  useEffect(()=>onSnapshot(issuerRef(session.bid),snapshot=>{setData(snapshot.data() as Issuer|undefined);setReady(true);},
    ()=>void task.run(async()=>{throw Error('Invoice settings could not be loaded.');})),[session.bid]);
  return <form className="panel module-card module-form" onSubmit={e=>{
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    void task.run(async()=>{
      await runTransaction(db,async tx=>{
        tx.set(issuerRef(session.bid),Object.fromEntries(Object.keys(issuerLabels).map(key=>[key,String(form.get(key)??'').trim()])));
      });
      setSaved(true);
    });
  }}><h2>{tr("Invoice issuer details")}</h2>
    {ready&&<div className="item-fields">{Object.entries(issuerLabels).map(([key,label])=><label key={key}>{tr(label)}
      <input name={key} type={key==='email'?'email':'text'} maxLength={key==='address'?300:120} defaultValue={data?.[key as keyof Issuer]} required/></label>)}</div>}
    {saved&&<p role="status">{tr("Invoice details saved.")}</p>}
    {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
    <button disabled={!ready||!online||task.busy}>{tr("Save invoice details")}</button>
  </form>;
}

function frenchWords(n:number):string{
  const small=['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize','quatorze','quinze','seize'];
  if(n<17)return small[n];
  if(n<20)return 'dix-'+small[n-10];
  if(n<70){
    const tens=['','','vingt','trente','quarante','cinquante','soixante'], rest=n%10;
    return tens[Math.floor(n/10)]+(rest===1?' et un':rest?'-'+small[rest]:'');
  }
  if(n<80)return 'soixante'+(n===71?' et ':'-')+frenchWords(n-60);
  if(n<100)return n===80?'quatre-vingts':'quatre-vingt-'+frenchWords(n-80);
  if(n<1000){
    const hundreds=Math.floor(n/100), rest=n%100;
    return (hundreds===1?'':small[hundreds]+' ')+'cent'+(rest?' '+frenchWords(rest):hundreds>1?'s':'');
  }
  const scale=n>=1_000_000_000?1_000_000_000:n>=1_000_000?1_000_000:1000;
  const word=scale===1000?'mille':scale===1_000_000?'million':'milliard';
  const whole=Math.floor(n/scale),remainder=n%scale;
  return (scale===1000&&whole===1?'':frenchWords(whole)+' ')+word+(scale!==1000&&whole>1?'s':'')+(remainder?' '+frenchWords(remainder):'');
}

function totals(lines:InvoiceLine[]){
  const net=lines.reduce((sum,line)=>sum+line.net,0),vat=lines.reduce((sum,line)=>sum+line.vat,0);
  return {net,vat,total:net+vat};
}
function totalsRows(invoice:Invoice){
  const {net,vat,total}=totals(invoice.lines);
  return [['Total H.T.',net],['FODEC',invoice.fodec],['T.V.A.',vat],['Timbre',invoice.stamp],['Total T.T.C.',total+invoice.fodec+invoice.stamp]] as const;
}
function totalInWords(invoice:Invoice,business:Business){
  const factor=10**business.exponent;
  const gross=totals(invoice.lines).total+invoice.fodec+invoice.stamp,whole=Math.floor(gross/factor),fraction=gross%factor;
  return frenchWords(whole)+' '+(whole===1?'dinar':'dinars')+(fraction?' et '+frenchWords(fraction)+' '+(fraction===1?'millime':'millimes'):'');
}
function invoiceNumber(row:Invoice){return row.number?String(row.number).padStart(6,'0'):'APERÇU';}

export function MonthlyDocuments({session,customer,details,store,sales,payments,online}:{
  session:Session;customer:Customer;details:CustomerDetails;store:string;sales:Sale[];payments:Payment[];online:boolean;
}){
  const {bid,business}=session;
  const today=day(new Date(),business.timezone);
  const [month,setMonth]=useState(today.slice(0,7));
  const [issuer,setIssuer]=useState<Issuer>();
  const [issued,setIssued]=useState<Invoice[]>([]);
  const [view,setView]=useState<'invoice'|'statement'>();
  const [fodec,setFodec]=useState(''),[stamp,setStamp]=useState('');
  const task=useTask();
  useEffect(()=>{
    const stopSettings=onSnapshot(issuerRef(bid),snapshot=>setIssuer(snapshot.data() as Issuer|undefined));
    const stopInvoices=onSnapshot(query(collection(db,'businesses',bid,'monthlyInvoices'),where('customerId','==',customer.id)),snapshot=>
      setIssued(snapshot.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>({id:d.id,...d.data()} as Invoice))));
    return ()=>{stopSettings();stopInvoices();};
  },[bid,customer.id]);
  const current=issued.find(row=>row.month===month&&row.store===store);
  const entries=sales.filter(row=>day(row.createdAt.toDate(),business.timezone).startsWith(month));
  const ids=new Set(sales.map(row=>row.id));
  const movements=payments.filter(row=>ids.has(row.saleId??row.id)&&day(row.createdAt.toDate(),business.timezone).startsWith(month))
    .sort((a,b)=>a.createdAt.toMillis()-b.createdAt.toMillis());
  const start=month+'-01';
  const opening=sales.filter(row=>day(row.createdAt.toDate(),business.timezone)<start).reduce((sum,row)=>sum+row.total,0)
    -payments.filter(row=>ids.has(row.saleId??row.id)&&day(row.createdAt.toDate(),business.timezone)<start).reduce((sum,row)=>sum+row.amount,0);
  const closing=opening+entries.reduce((sum,row)=>sum+row.total,0)-movements.reduce((sum,row)=>sum+row.amount,0);
  const lines=entries.flatMap(row=>saleLines(row).map(line=>({quantity:line.quantity,description:line.name,net:line.quantity*line.price-(line.vatAmount??0),vat:line.vatAmount??0})));
  let charges:{fodec:number;stamp:number}|undefined;
  try{
    if(fodec.trim()&&stamp.trim())charges={fodec:parseMoney(fodec,business.exponent),stamp:parseMoney(stamp,business.exponent)};
  }catch{/* The owner may still be entering an amount. */}
  const draft:Invoice={
    id:customer.id+'_'+store+'_'+month,month,store,customerId:customer.id,customer:customer.name,address:details.address,
    fiscalId:details.fiscalId??'',issuer:issuer??{activity:'',address:'',city:'',bank:'',fiscalId:'',phone:'',email:''},name:business.name,
    logo:business.receiptLogo??'',lines,sourceIds:entries.map(row=>row.id),number:0,fodec:charges?.fodec??0,stamp:charges?.stamp??0
  };
  const invoice=current??draft;
  const issueReady=charges&&charges.fodec<=100_000_000&&charges.stamp<=100_000_000&&issuer&&Object.values(issuer).every(Boolean)&&details.address&&entries.length>0&&entries.length<=120&&
    entries.every(row=>saleLines(row).every(line=>line.vatAmount!==undefined));
  const fmt=(amount:number)=>money(amount,business);
  const statementRows=[
    ...entries.map(row=>({date:row.createdAt,reference:refLabel(row.id),label:'Vente',charge:row.total,payment:0})),
    ...movements.map(row=>({date:row.createdAt,reference:refLabel(row.saleId??row.id),label:paymentChannels[row.method],charge:0,payment:row.amount}))
  ].sort((a,b)=>a.date.toMillis()-b.date.toMillis());
  async function issue(){
    if(!issueReady)throw Error('Complete issuer and customer details and check sale tax data.');
    const ref=storeDoc(db,bid,'monthlyInvoices',draft.id);
    const counter=storeDoc(db,bid,'invoiceCounters','monthly');
    await runTransaction(db,async tx=>{
      const [saved,next]=await Promise.all([tx.get(ref),tx.get(counter)]);
      if(saved.exists())return;
      const claims=await Promise.all(draft.sourceIds.map(id=>tx.get(storeDoc(db,bid,'invoiceSales',id))));
      if(claims.some(row=>row.exists()))throw Error('A source sale is already linked to an invoice.');
      const number=(next.data()?.number??0)+1;
      const {id,...snapshot}=draft;
      tx.set(ref,{...snapshot,number,createdAt:serverTimestamp()});
      tx.set(counter,{number,invoice:id});
      claims.forEach(row=>tx.set(row.ref,{invoice:id}));
    });
  }
  async function exportPdf(mode:'save'|'share'){
    const {jsPDF}=await import('jspdf');
    const pdf=new jsPDF();
    let y=17;
    const line=(content:string,size=10)=>{
      pdf.setFontSize(size);
      const words=pdf.splitTextToSize(content,178);
      if(y+words.length*5>281){pdf.addPage();y=17;}
      pdf.text(words,16,y);y+=words.length*5+2;
    };
    const statement=view==='statement';
    if(invoice.logo)pdf.addImage(invoice.logo,'JPEG',153,13,39,23,undefined,'FAST');
    line(invoice.name,17);
    for(const key of Object.keys(issuerLabels) as (keyof Issuer)[]){
      if(invoice.issuer[key])line((['bank','fiscalId','phone','email'].includes(key)?issuerLabels[key]+' · ':'')+invoice.issuer[key],9);
    }
    y+=3;
    line(statement?'RELEVÉ MENSUEL':'FACTURE '+invoiceNumber(invoice),15);
    line(invoice.issuer.city+' · '+(invoice.createdAt?day(invoice.createdAt.toDate(),business.timezone):today)+' · '+month);
    line('Client '+invoice.customer);line('Adresse '+invoice.address);line('MF '+invoice.fiscalId);
    const headers=statement?['Date','Référence / opération','Vente','Règlement']:columns;
    const xs=[16,44,145,176];
    const tableHeader=()=>{
      pdf.setFontSize(9);pdf.setFillColor(233,241,238);pdf.rect(15,y-5,181,8,'F');
      headers.forEach((heading,i)=>pdf.text(heading,xs[i],y));y+=8;
    };
    tableHeader();
    const values=statement?statementRows.map(row=>[day(row.date.toDate(),business.timezone),row.reference+' '+row.label,
      row.charge?fmt(row.charge):'—',row.payment?fmt(row.payment):'—']):invoice.lines.map(row=>[String(row.quantity),row.description,fmt(row.net/row.quantity),fmt(row.net)]);
    for(const cells of values){
      const wrapped=pdf.splitTextToSize(cells[1],94);
      const height=Math.max(7,wrapped.length*4+3);
      if(y+height>275){pdf.addPage();y=17;tableHeader();}
      pdf.setFontSize(8);
      pdf.text(cells[0],xs[0],y);pdf.text(wrapped,xs[1],y);
      pdf.text(cells[2],xs[2],y);pdf.text(cells[3],xs[3],y);
      y+=height;
    }
    if(y>237){pdf.addPage();y=17;}
    if(statement){line('Solde initial · '+fmt(opening));line('Solde final · '+fmt(closing));}
    else{
      for(const [label,value] of totalsRows(invoice))line(label+'   '+fmt(value));
      line('Arrêtée la présente facture à la somme de '+totalInWords(invoice,business));
      line('Signature');
    }
    const name=(statement?'releve-':'facture-'+invoiceNumber(invoice)+'-')+month+'.pdf';
    const file=new File([pdf.output('blob')],name,{type:'application/pdf'});
    if(mode==='share'&&navigator.canShare?.({files:[file]})){
      await navigator.share({files:[file],title:name});return;
    }
    const bridge=(window as Window&{OrdoPhone?:{savePdf:(data:string,name:string)=>void}}).OrdoPhone;
    if(bridge)bridge.savePdf(pdf.output('datauristring').split(',')[1],name);else pdf.save(name);
  }
  if(!details.fiscalId&&!issued.length)return null;
  return <section className="panel module-card"><div className="module-card-heading"><Icon name="quote"/><h2>{tr("Monthly documents")}</h2></div>
    <div className="invoice-actions"><label>{tr("Month")}<input type="month" max={today.slice(0,7)} value={month} onChange={e=>setMonth(e.target.value||today.slice(0,7))}/></label>
      <div className="module-actions">
      {(details.fiscalId||current)&&<button aria-pressed={view==='invoice'} onClick={()=>setView('invoice')}><Icon name="quote"/> {tr("Monthly invoice")}</button>}
      {details.fiscalId&&<button aria-pressed={view==='statement'} onClick={()=>setView('statement')}><Icon name="history"/> {tr("Monthly receipt")}</button>}</div>
    </div>
    {view&&<><article className="invoice-preview stack">
      <div className="invoice-header"><div><h3>{invoice.name}</h3><p>{invoice.issuer.activity}</p><p>{invoice.issuer.address}</p>
        <p>CCB / RIB · {invoice.issuer.bank}</p><p>MF · {invoice.issuer.fiscalId}</p><p>{invoice.issuer.phone} · {invoice.issuer.email}</p></div>
        <div className="invoice-title">{invoice.logo&&<img className="receipt-logo" src={invoice.logo} alt=""/>}
          <h3>{view==='invoice'?'Facture · '+invoiceNumber(invoice):'Relevé mensuel des ventes et règlements'}</h3>
          <p>{invoice.issuer.city} · {invoice.createdAt?day(invoice.createdAt.toDate(),business.timezone):today} · {month}</p>
        </div>
      </div>
      <div className="invoice-customer"><strong>{invoice.customer}</strong><p>{invoice.address}</p><p>MF · {invoice.fiscalId}</p></div>
      {view==='invoice'?<>
        <table className="table"><thead><tr>{columns.map(label=><th key={label}>{label}</th>)}</tr></thead>
          <tbody>{invoice.lines.map((row,i)=><tr key={i}><td>{row.quantity}</td><td>{row.description}</td><td>{fmt(row.net/row.quantity)}</td><td>{fmt(row.net)}</td></tr>)}</tbody></table>
        <div className="invoice-footer"><div className="stack"><p>Arrêtée la présente facture à la somme de {totalInWords(invoice,business)}</p><p>Signature</p></div>
          <dl>{totalsRows(invoice).map(([label,value])=><div className="invoice-total" key={label}><dt>{label}</dt><dd>{fmt(value)}</dd></div>)}</dl>
        </div>
      </>:<>
        <p>Solde initial · {fmt(opening)}</p>
        {statementRows.map((row,i)=><p key={i}>{time(row.date,business)} · {row.reference} · {row.label} · {fmt(row.charge||row.payment)}</p>)}
        <strong>Solde final · {fmt(closing)}</strong>
      </>}
    </article>
    {view==='invoice'&&!current&&<div className="item-fields">
      <label>FODEC ({business.currency})<input inputMode="decimal" value={fodec} onChange={e=>setFodec(e.target.value)}/></label>
      <label>Timbre ({business.currency})<input inputMode="decimal" value={stamp} onChange={e=>setStamp(e.target.value)}/></label>
      <small>{tr("Enter the applicable charges, including 0 where none applies.")}</small>
    </div>}
    {view==='invoice'&&!current&&!issueReady&&<p className="quiet">{tr("Issuing requires complete invoice details and 1–120 sales with recorded TVA.")}</p>}
    <div className="row wrap">
      {view==='invoice'&&!current&&<button className="primary" disabled={!online||task.busy||!issueReady} onClick={()=>void task.run(issue)}>{tr("Issue invoice")}</button>}
      <button onClick={()=>{
        const bridge=(window as Window&{OrdoPhone?:{printReceipt:()=>void}}).OrdoPhone;
        if(bridge)bridge.printReceipt();else window.print();
      }}>{tr("Print")}</button>
      <button disabled={task.busy} onClick={()=>void task.run(()=>exportPdf('save'))}>{tr("Save PDF")}</button>
      <button disabled={task.busy} onClick={()=>void task.run(()=>exportPdf('share'))}>{tr("Share PDF")}</button>
    </div></>}
    {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
  </section>;
}
