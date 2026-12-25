import {useEffect,useState,type CSSProperties,type PointerEvent as ReactPointerEvent} from 'react';
import {collection,onSnapshot} from 'firebase/firestore';
import mark from '../../assets/brand/ordo-mark.png?inline';
import {language,tr} from './language';
import {discountedLineTotal,money,paymentChannels,paymentLabel,receiptVat,saleLines,type Business,type Payment,type Sale} from './model';
import {db,type Session} from './ui';
import {billSizes,billSizeKeys,fontFor,parseBillTemplate,type BillDoc,type BillElement,type BillSize,type BillTemplate} from './billDefaults';
import './bill.css';

const pt=(value:number)=>value*0.352778;

export type BillData={business:Business;sale:Sale;amountPaid:number;revision?:Payment;storeName:string};

function formatDate(value:Payment['createdAt']|Sale['createdAt'],business:Business){
  return value?new Intl.DateTimeFormat(language(),{dateStyle:'short',timeStyle:'short',timeZone:business.timezone}).format(value.toDate()):'';
}
const refLabel=(id:string)=>id.slice(0,8).toUpperCase();

export function useBillTemplates(bid:string){
  const [templates,setTemplates]=useState<Partial<Record<BillSize,BillTemplate>>>({});
  useEffect(()=>{
    setTemplates({});
    return onSnapshot(collection(db,'businesses',bid,'billTemplates'),snapshot=>{
      const next:Partial<Record<BillSize,BillTemplate>>={};
      snapshot.docs.forEach(doc=>{
        const data={...doc.data(),size:doc.id} as BillDoc;
        if(billSizeKeys.includes(doc.id as BillSize))next[data.size]=parseBillTemplate(data.size,data);
      });
      setTemplates(next);
    },()=>setTemplates({}));
  },[bid]);
  return templates;
}

export function useBillFormat(session:Session){
  const key='ordo:bill-format:'+session.bid+':'+session.user.uid;
  const fallback:BillSize=session.business.receiptWidth==='58'?'small':session.business.receiptWidth==='80'?'medium':'large';
  const [size,setSizeState]=useState<BillSize>(()=>{
    try{const saved=localStorage.getItem(key);return saved==='small'||saved==='medium'||saved==='large'?saved:fallback;}catch{return fallback;}
  });
  const setSize=(next:BillSize)=>{
    setSizeState(next);
    try{localStorage.setItem(key,next);}catch{/* Ignore private-mode storage errors. */}
  };
  return [size,setSize] as const;
}

export function useAutoPrint(session:Session){
  const key='ordo:receipt-print:'+session.bid+':'+session.user.uid;
  const [enabled,setEnabled]=useState(()=>{try{return localStorage.getItem(key)==='true';}catch{return false;}});
  return [enabled,(next:boolean)=>{
    setEnabled(next);
    try{localStorage.setItem(key,String(next));}catch{/* Ignore private-mode storage errors. */}
  }] as const;
}

export function AutoPrintOption({enabled,onChange}:{enabled:boolean;onChange:(enabled:boolean)=>void}){
  return <label className="row receipt-print-option"><input type="checkbox" checked={enabled} onChange={event=>onChange(event.target.checked)}/>{tr("Print receipt after sale")}</label>;
}

export function BillFormatSelect({size,onChange,label}:{size:BillSize;onChange:(size:BillSize)=>void;label?:string}){
  return <label className="bill-format-select">{label??tr('Bill format')}
    <select aria-label={tr('Bill format')} value={size} onChange={event=>onChange(event.target.value as BillSize)}>
      {billSizeKeys.map(key=><option key={key} value={key}>{tr(billSizes[key].label)} · {billSizes[key].paper}</option>)}
    </select>
  </label>;
}

function paymentRows({sale,amountPaid,revision,business}:BillData):[string,string][]{
  const rows:[string,string][]=[];
  rows.push([tr('Payment'),tr(amountPaid>=sale.total?'Paid':amountPaid>0?'Partially paid':'Unpaid')]);
  if(sale.method!=='cash')rows.push([tr('Amount paid'),money(amountPaid,business)],[tr('Balance due'),money(sale.total-amountPaid,business)]);
  if(revision)rows.push([tr('Latest payment')+' · '+paymentLabel(revision),money(revision.amount,business)]);
  if(revision?.method==='cash')rows.push([tr('Change'),money((revision.tendered??revision.amount)-revision.amount,business)]);
  if(sale.channel&&!sale.cash)rows.push([tr('Payment method'),paymentChannels[sale.channel]]);
  if(sale.cash)rows.push([paymentChannels.card,money(sale.total-sale.cash,business)],[paymentChannels.cash,money(sale.cash,business)]);
  if(sale.method==='cash'&&(!sale.channel||sale.channel==='cash'))rows.push([tr('Cash received'),money(sale.received,business)],[tr('Change'),money(sale.received-sale.total,business)]);
  return rows;
}

function totalRows(data:BillData):[string,string,boolean?][]{
  const {sale,business}=data,lines=saleLines(sale),tax=receiptVat(sale),byRate=new Map<number,number>();
  const discount=lines.reduce((sum,line)=>sum+(line.discount??0),0);
  if(tax)for(const line of lines){const rate=line.vatRateBps??0;byRate.set(rate,(byRate.get(rate)??0)+(line.vatAmount??0));}
  const rows:[string,string,boolean?][]=[];
  if(discount>0)rows.push([tr('Discount'),'−'+money(discount,business)]);
  if(tax){
    rows.push([tr('Subtotal (HT)'),money(tax.net,business)]);
    [...byRate].sort(([a],[b])=>a-b).forEach(([rate,amount])=>
      rows.push([rate===0?tr('No TVA'):'TVA '+new Intl.NumberFormat(language(),{style:'percent',maximumFractionDigits:2}).format(rate/10000),money(amount,business)]));
  }
  rows.push([tr(tax?'Total (TTC)':'Total'),money(sale.total,business),true]);
  return rows;
}

function interpolate(text:BillData,raw:string|undefined){
  const {business,sale,storeName,amountPaid,revision}=text;
  const dict:Record<string,string>={
    business:business.name,store:storeName,receipt:refLabel(sale.id),date:formatDate(revision?.createdAt??sale.createdAt,business),
    customer:sale.customer??'',total:money(sale.total,business),cashier:sale.actor,register:sale.register,paid:money(amountPaid,business),
  };
  return (raw??'').replace(/\{(\w+)\}/g,(_,key:string)=>dict[key]??'');
}

function elementHeight(el:BillElement,data:BillData,size:BillSize,fontPt:number){
  const {sale,business}=data;
  const lineH=pt(fontPt)*1.32;
  const textHeight=(value:string,width:number)=>{
    const charW=pt(fontPt)*0.53;
    const lines=Math.max(1,Math.ceil((value.length*charW)/Math.max(1,width)));
    return lines*lineH;
  };
  if(el.type==='logo')return size==='large'?20:size==='medium'?15:10;
  if(el.type==='divider')return 3;
  if(el.type==='business')return textHeight(business.name,el.w);
  if(el.type==='store')return textHeight(data.storeName+' · '+tr('Register')+' '+sale.register,el.w);
  if(el.type==='receipt')return textHeight(tr('Receipt')+' '+refLabel(sale.id)+(data.revision?'-'+data.revision.sequence:''),el.w)+lineH*0.6;
  if(el.type==='customer'){
    if(!sale.customer)return 0;
    return textHeight(tr('Customer')+' '+sale.customer+(sale.customerPhone?' · '+sale.customerPhone:''),el.w);
  }
  if(el.type==='text')return Math.max(lineH,textHeight(interpolate(data,el.text),el.w));
  if(el.type==='items'){
    const lines=saleLines(sale);
    const header=lineH+2;
    const rows=lines.reduce((total,line)=>{
      const nameWidth=Math.max(8,el.w*0.52);
      const charW=pt(fontPt)*0.53;
      const nameLines=Math.max(1,Math.ceil((line.name.length*charW)/nameWidth));
      const discountLines=line.discount?1:0;
      return total+Math.max(nameLines,discountLines)*lineH+1.8;
    },0);
    return header+rows+1;
  }
  if(el.type==='totals')return totalRows(data).length*(lineH+1.2)+1;
  if(el.type==='payment')return paymentRows(data).length*(lineH+1.2)+1;
  return lineH;
}

export function BillDocument({data,size,template,editing=false,selectedId,onSelect,onPointerDown}:{
  data:BillData;size:BillSize;template:BillTemplate;editing?:boolean;selectedId?:string;
  onSelect?:(id:string)=>void;onPointerDown?:(event:ReactPointerEvent<HTMLDivElement>,el:BillElement)=>void;
}){
  const {business,sale,amountPaid,revision,storeName}=data,theme=template.theme;
  const lines=saleLines(sale),totals=totalRows(data),payments=paymentRows(data);
  const defaultFont=size==='large'?11:size==='medium'?8.4:7;
  const visible=template.elements.filter(el=>editing||el.visible!==false);
  const placed:{element:BillElement;top:number}[]=[];
  const boxes:{x:number;w:number;bottom:number}[]=[];
  [...visible].sort((a,b)=>a.y-b.y||a.x-b.x).forEach(element=>{
    const fontPt=element.fontSize??defaultFont;
    const height=elementHeight(element,data,size,fontPt);
    let top=element.y;
    for(const box of boxes){
      const overlaps=box.x<element.x+element.w&&box.x+box.w>element.x;
      if(overlaps&&box.bottom+1.2>top)top=box.bottom+1.2;
    }
    boxes.push({x:element.x,w:element.w,bottom:top+height});
    placed.push({element,top});
  });
  const bottom=boxes.reduce((max,box)=>Math.max(max,box.bottom),0);
  const height=Math.max(billSizes[size].minHeight,bottom+4);
  const ref=refLabel(sale.id)+(revision?'-'+revision.sequence:'');
  const style={
    width:billSizes[size].width+'mm',height:height+'mm',minHeight:billSizes[size].minHeight+'mm',
    background:theme.background,color:theme.text,fontFamily:fontFor(theme.font),
    '--bill-accent':theme.accent,
  } as CSSProperties;
  function content(el:BillElement){
    const fontPt=el.fontSize??defaultFont;
    const inner:CSSProperties={fontSize:fontPt+'pt',textAlign:el.align??'left',fontWeight:el.bold?700:400};
    switch(el.type){
      case 'logo':return <div className="bill-logo" style={{textAlign:el.align??'left'}}><img src={business.receiptLogo||mark} alt=""/></div>;
      case 'business':return <div style={inner}>{business.name}</div>;
      case 'store':return <div style={inner}>{storeName} · {tr('Register')} {sale.register}</div>;
      case 'receipt':return <div style={inner}><strong>{tr('Receipt')} {ref}</strong><div className="bill-meta">{formatDate(revision?.createdAt??sale.createdAt,business)}</div></div>;
      case 'customer':return sale.customer||editing?<div style={inner}><strong>{tr('Customer')}</strong> {sale.customer||'—'}{sale.customerPhone?' · '+sale.customerPhone:''}</div>:null;
      case 'items':return <table className="bill-items" style={inner}>
        <thead><tr><th>{tr('Item')}</th><th className="bill-qty">{tr('Qty')}</th><th className="bill-unit">{tr('Unit price')}</th><th className="bill-amount">{tr('Amount')}</th></tr></thead>
        <tbody>{lines.map(line=><tr key={line.product}>
          <td>{line.name}{!!line.discount&&<small className="bill-discount">{tr('Discount')} −{money(line.discount,business)}</small>}</td>
          <td className="bill-qty">{line.quantity}</td><td className="bill-unit">{money(line.price,business)}</td><td className="bill-amount">{money(discountedLineTotal(line),business)}</td>
        </tr>)}</tbody></table>;
      case 'totals':return <dl className="bill-rows" style={inner}>{totals.map(([label,value,strong],index)=><div className={'bill-row'+(strong?' bill-row-strong':'')} key={label+index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
      case 'payment':return <dl className="bill-rows" style={inner}>{payments.map(([label,value],index)=><div className="bill-row" key={label+index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
      case 'text':return <div style={inner}>{interpolate(data,el.text)}</div>;
      case 'divider':return <div className="bill-divider" style={{borderColor:el.color??theme.accent}}/>;
    }
  }
  return <article className={'bill-document'+(theme.border?' bill-bordered':'')+(editing?' bill-editing':'')} data-size={size} style={style}>
    {placed.map(({element,top})=>{
      const fontSize=element.fontSize??defaultFont;
      const selected=editing&&selectedId===element.id;
      return <div key={element.id} data-bill-element={element.id}
        className={'bill-el bill-el-'+element.type+(selected?' selected':'')+(editing&&element.visible===false?' bill-hidden':'')}
        style={{position:'absolute',left:element.x+'mm',top:top+'mm',width:element.w+'mm',fontSize:fontSize+'pt',color:element.color,opacity:editing&&element.visible===false?0.28:1, ...(editing?{cursor:'grab'}:{})}}
        onClick={editing?(event=>{event.stopPropagation();onSelect?.(element.id);}):undefined}
        onPointerDown={editing&&onPointerDown?(event=>{event.stopPropagation();onPointerDown(event,element);}):undefined}>
        {content(element)}
        {editing&&<span className="bill-el-tag">{tr('Drag')}</span>}
      </div>;
    })}
  </article>;
}

export function ReceiptDocument({sale,amountPaid,revision,session,storeName,size,template}:{
  sale:Sale;amountPaid:number;revision?:Payment;session:Session;storeName:string;size:BillSize;template?:BillTemplate;
}){
  return <BillDocument data={{business:session.business,sale,amountPaid,revision,storeName}} size={size}
    template={template??parseBillTemplate(size)}/>;
}
