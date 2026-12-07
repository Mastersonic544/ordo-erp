import type { ReactNode } from 'react';
import { language,tr } from '../../../packages/contracts/language';
import { money,type Business,type Sale } from '../../../packages/contracts/model';

type DashboardProps = {
  business:Business;
  stores:{id:string;name:string}[];
  sales:Sale[]|undefined;
  collected:number|undefined;
  profit:{amount:number|null;missingReceipts:number}|undefined;
  date:string;
  today:string;
  yesterday:string;
  onDate:(date:string)=>void;
  monthly:boolean;
  onMonthly:(value:boolean)=>void;
  stock:ReactNode;
  recent:ReactNode;
  alerts:ReactNode;
};

export function Dashboard({business,stores,sales,collected,profit,date,today,yesterday,onDate,monthly,onMonthly,stock,recent,alerts}:DashboardProps){
  const format=(amount:number)=>money(amount,business);
  const billCount=(count:number)=>new Intl.NumberFormat(language()).format(count);
  const gross=sales?.reduce((sum,sale)=>sum+sale.total,0)??0;
  const binFormatter=new Intl.DateTimeFormat('en-GB',monthly?{timeZone:business.timezone,day:'numeric'}:
    {timeZone:business.timezone,hour:'2-digit',hourCycle:'h23'});
  const daysInMonth=new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),0)).getUTCDate();
  const counts=Array<number>(monthly?daysInMonth:24).fill(0);
  for(const sale of sales??[])counts[Number(binFormatter.format(sale.createdAt.toDate()))-(monthly?1:0)]++;
  const peak=Math.max(...counts);
  const label=(index:number)=>monthly?String(index+1):String(index).padStart(2,'0')+':00';
  const peakIndex=counts.indexOf(peak);
  const chartTitle=monthly?'Purchases by day':'Purchases by hour';
  const dateLabel=monthly?'Sales month':'Sales date';
  const totals=stores.map(store=>({...store,total:sales?.reduce((sum,sale)=>(sale.store??'main')===store.id?sum+sale.total:sum,0)??0}))
    .sort((first,second)=>second.total-first.total||first.name.localeCompare(second.name));
  const max=totals[0]?.total??0;
  const metrics=[
    {name:'Sales total',value:sales?format(gross):'—'},
    {name:'Cash collected',value:collected===undefined?'—':format(collected)},
    {name:'Gross profit',value:typeof profit?.amount==='number'?format(profit.amount):'—',
      note:profit?.missingReceipts?billCount(profit.missingReceipts)+' '+tr(profit.missingReceipts===1?'receipt missing costs':'receipts missing costs'):undefined},
    {name:'Receipts',value:sales?billCount(sales.length):'—'}
  ];

  return <div className="dashboard stack">
    <div className="dashboard-heading">
      <div><h1>{tr('Overview')}</h1><p className="quiet">{new Intl.DateTimeFormat(language(),monthly?{month:'long',year:'numeric',timeZone:'UTC'}:{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'))}</p></div>
      <div className="dashboard-period">
        <div className="dashboard-quick-dates" aria-label={tr('Period')}>
          <button aria-pressed={!monthly} onClick={()=>onMonthly(false)}>{tr('Daily')}</button>
          <button aria-pressed={monthly} onClick={()=>onMonthly(true)}>{tr('Monthly')}</button>
        </div>
        {!monthly&&<div className="dashboard-quick-dates" aria-label={tr('Sales date')}>
          <button aria-pressed={date===today} onClick={()=>onDate('')}>{tr('Today')}</button>
          <button aria-pressed={date===yesterday} onClick={()=>onDate(yesterday)}>{tr('Yesterday')}</button>
        </div>}

      </div>
    </div>
    {alerts}
    <section className="dashboard-metrics" aria-label={tr('Key metrics')}>
      {metrics.map(metric=><article className="panel dashboard-metric" key={metric.name}>
        <span>{tr(metric.name)}</span><strong>{metric.value}</strong>
        {metric.note&&<small>{tr(metric.note)}</small>}
      </article>)}
    </section>
    <div className="dashboard-charts">
      <section className="panel dashboard-card stack">
        <h2>{tr('Sales by store')}</h2>
        {sales?<ul className="dashboard-bars">{totals.map(store=><li key={store.id}>
          <div className="row between"><span>{store.name}</span><strong>{format(store.total)}</strong></div>
          <div className="dashboard-bar" aria-hidden="true"><span style={{width:(max?100*store.total/max:0)+'%'}}/></div>
        </li>)}</ul>:<p className="empty">{tr('Sales totals are unavailable.')}</p>}
      </section>
      <section className="panel dashboard-card stack">
        <div className="dashboard-heading"><h2>{tr(chartTitle)}</h2>
          <label className="dashboard-date">{tr(dateLabel)}
            <input type={monthly?'month':'date'} value={monthly?date.slice(0,7):date} max={monthly?today.slice(0,7):today}
              onChange={event=>onDate(event.target.value&&monthly?event.target.value+'-01':event.target.value)}/>
          </label>
        </div>
        {!sales?<p className="empty">{tr('Sales totals are unavailable.')}</p>:peak===0?<p className="empty">{tr(monthly?'No purchases for this month.':'No purchases for this date.')}</p>:<>
          <p className="quiet">{tr(monthly?'Busiest day':'Busiest hour')}: <strong>{label(peakIndex)}</strong> · {billCount(peak)} {tr(peak===1?'Receipt':'Receipts').toLowerCase()}</p>
          <ol className="dashboard-hour-bars" aria-label={tr(chartTitle)} style={{gridTemplateColumns:'repeat('+counts.length+',minmax(0,1fr))'}}>
            {counts.map((count,hour)=><li key={hour} title={label(hour)+' · '+billCount(count)}>
              <span className="dashboard-hour-column" aria-hidden="true" style={{height:(count/peak*100)+'%'}}/>
              <span className="visually-hidden">{label(hour)}: {billCount(count)} {tr(count===1?'Receipt':'Receipts').toLowerCase()}</span>
            </li>)}
          </ol>
          <div className="dashboard-hour-labels" aria-hidden="true">
            {(monthly?[0,5,10,15,20,25]:[0,4,8,12,16,20]).map(hour=><small key={hour}>{label(hour)}</small>)}
          </div>
        </>}
      </section>
    </div>
    <div className="dashboard-charts dashboard-details">
      <section className="panel dashboard-card"><h2>{tr('Main store low stock')}</h2>{stock}</section>
      <section className="panel dashboard-card"><h2>{tr('Recent sales')}</h2>{recent}</section>
    </div>
  </div>;
}

