import {createPortal} from 'react-dom';
import {Donut,LineChart} from './Charts';
import mark from '../../../assets/brand/ordo-mark.png?inline';
import {language,tr} from '../../../packages/contracts/language';
import {discountedLineTotal,money,paymentChannels,saleLines,type Business,type Payment,type Sale} from '../../../packages/contracts/model';

export type RecapRow={key:string;label:string;count:number;amount:number;collected?:number};
export type RecapSection={title:string;label:string;count:string;amount:string;rows:RecapRow[]};
export type RecapFigure=[label:string,value:string];

const add=(rows:Map<string,RecapRow>,key:string,label:string,count:number,amount:number,collected=0)=>{
  const row=rows.get(key)??{key,label,count:0,amount:0,collected:0};
  rows.set(key,{...row,count:row.count+count,amount:row.amount+amount,collected:row.collected!+collected});
};
const largest=(rows:Map<string,RecapRow>)=>[...rows.values()].sort((a,b)=>b.amount-a.amount||b.count-a.count);

// The screen cards and the printed page both read these sections, so they can never disagree.
export function recapSections({sales,payments,bySale,nameOf,storeOf,bucket,timeline}:{
  sales:Sale[];payments:Payment[];bySale:Map<string,Sale>;nameOf:(id:string)=>string;storeOf:(id?:string)=>string;
  bucket:(sale:Sale)=>string;timeline:string;
}):RecapSection[]{
  const cashiers=new Map<string,RecapRow>(),methods=new Map<string,RecapRow>(),items=new Map<string,RecapRow>(),stores=new Map<string,RecapRow>(),times=new Map<string,RecapRow>();
  for(const sale of sales){
    add(cashiers,sale.actor,nameOf(sale.actor),1,sale.total);
    add(stores,sale.store??'main',storeOf(sale.store),1,sale.total);
    add(times,bucket(sale),bucket(sale),1,sale.total);
    for(const line of saleLines(sale))add(items,line.product,line.name,line.quantity,discountedLineTotal(line));
  }
  for(const payment of payments){
    const worker=collectedBy(payment);
    add(cashiers,worker,nameOf(worker),0,0,payment.amount);
    add(methods,payment.method,paymentChannels[payment.method],1,payment.amount-(payment.cash??0));
    if(payment.cash)add(methods,'cash',paymentChannels.cash,1,payment.cash);
    const store=bySale.get(payment.saleId??payment.id)?.store;
    add(stores,store??'main',storeOf(store),0,0,payment.amount);
  }
  return [
    {title:'Sales by cashier',label:'Cashier',count:'Receipts',amount:'Sales billed',rows:largest(cashiers)},
    {title:'Payments by method',label:'Payment method',count:'Payments',amount:'Amount',rows:largest(methods).map(({collected,...row})=>row)},
    {title:'Best-selling items',label:'Item',count:'Qty',amount:'Amount',rows:largest(items).map(({collected,...row})=>row)},
    {title:timeline,label:'Period',count:'Receipts',amount:'Sales billed',rows:[...times.values()].sort((a,b)=>a.key.localeCompare(b.key)).map(({collected,...row})=>row)},
    ...(stores.size>1?[{title:'Sales by store',label:'Store',count:'Receipts',amount:'Sales billed',rows:largest(stores)}]:[]),
  ];
}
export const collectedBy=(payment:Payment&{recordedBy?:string})=>payment.recordedBy??payment.actor;

// Time reads best as a line, shares as a donut, and only comparisons stay as bars.
export function RecapCards({sections,business,ready}:{sections:RecapSection[];business:Business;ready:boolean}){
  const format=(amount:number)=>money(amount,business);
  const kind=(section:RecapSection)=>section.label==='Period'?'line':section.label==='Payment method'?'donut':'bars';
  const order={line:0,donut:1,bars:2};
  return <div className="finance-charts">{[...sections].sort((a,b)=>order[kind(a)]-order[kind(b)]).map(section=>{
    const top=Math.max(1,...section.rows.map(row=>row.amount)),shape=kind(section);
    return <section className={'panel module-card finance-chart-'+shape} key={section.title}><h2>{tr(section.title)}</h2>
      {!section.rows.length?<p className="empty">{ready?tr('No records in this period.'):'—'}</p>:
      shape==='line'?<LineChart rows={section.rows} format={format} label={tr(section.title)}/>:
      shape==='donut'?<Donut rows={section.rows} format={format}/>:
      <ul className="dashboard-bars">{section.rows.slice(0,12).map(row=><li key={row.key}>
        <div className="row between"><span>{row.label}<br/><small>{row.count} {tr(section.count).toLowerCase()}{row.collected!==undefined&&' · '+tr('Collected')+' '+format(row.collected)}</small></span><strong>{format(row.amount)}</strong></div>
        <div className="dashboard-bar" aria-hidden="true"><span style={{width:100*row.amount/top+'%'}}/></div>
      </li>)}</ul>}
    </section>;
  })}</div>;
}

export function PrintedRecap({title,period,scope,figures,sections,business}:{
  title:string;period:string;scope:string;figures:RecapFigure[];sections:RecapSection[];business:Business;
}){
  return createPortal(<article className="finance-recap">
    <div className="finance-recap-head"><img src={business.receiptLogo||mark} alt=""/><div><h1>{tr(title)}</h1><strong>{period}</strong></div>
      <div className="end"><strong>{business.name}</strong><br/>{scope}<br/><small>{tr('Printed')} {new Intl.DateTimeFormat(language(),{dateStyle:'short',timeStyle:'short',timeZone:business.timezone}).format(new Date())}</small></div></div>
    <dl className="finance-recap-figures">{figures.map(([label,value])=><div key={label}><dt>{tr(label)}</dt><dd>{value}</dd></div>)}</dl>
    {sections.filter(section=>section.rows.length).map(section=>{
      const collected=section.rows.some(row=>row.collected!==undefined),rows=section.rows.slice(0,section.label==='Item'?20:undefined);
      return <table key={section.title}><caption>{tr(section.title)}</caption>
        <thead><tr><th>{tr(section.label)}</th><th>{tr(section.count)}</th><th>{tr(section.amount)}</th>{collected&&<th>{tr('Collected')}</th>}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.key}><td>{row.label}</td><td>{row.count}</td><td>{money(row.amount,business)}</td>{collected&&<td>{money(row.collected??0,business)}</td>}</tr>)}</tbody></table>;
    })}
  </article>,document.body);
}
