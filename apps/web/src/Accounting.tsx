import { language,tr } from '../../../packages/contracts/language';
import { discountedLineTotal,money,saleLines,type Business,type Sale } from '../../../packages/contracts/model';

export function Accounting({business,sales,date,today,monthly,onDate,onMonthly}:{
  business:Business; sales?:Sale[]; date:string; today:string; monthly:boolean;
  onDate:(date:string)=>void; onMonthly:(monthly:boolean)=>void;
}) {
  const lines=(sales??[]).flatMap(sale=>saleLines(sale).map((line,index)=>({
    sale,line,index,gross:discountedLineTotal(line),
  })));
  const recorded=lines.filter(row=>row.line.vatAmount!==undefined);
  const knownGross=recorded.reduce((sum,row)=>sum+row.gross,0);
  const vat=recorded.reduce((sum,row)=>sum+(row.line.vatAmount??0),0);
  const period=monthly?date.slice(0,7):date;
  function download() {
    const decimal=(amount:number)=>(amount/10**business.exponent).toFixed(business.exponent);
    const quote=(value:string)=>'"'+(/^[=+\-@\t\r\n]/.test(value)?"'":'')+value.replaceAll('"','""')+'"';
    const rows=lines.map(({sale,line,index,gross})=>[
      sale.createdAt.toDate().toISOString(),quote(sale.id),index+1,quote(sale.store??'main'),
      line.quantity,quote(sale.currency),decimal(gross),
      line.vatAmount===undefined?'':decimal(gross-line.vatAmount),
      line.vatRateBps===undefined?'':line.vatRateBps/100,
      line.vatAmount===undefined?'':decimal(line.vatAmount),
    ].join(','));
    const csv=['Record timestamp (UTC),Receipt ID,Line,Store ID,Quantity,Currency,TTC,HT,TVA rate (%),TVA',...rows].join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='ordo-sales-tva-'+period+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1_000);
  }
  return <div className="stack">
    <h1>{tr("Sales accounting")}</h1>
    <div className="form-fields">
      <label>{tr("Period")}<select value={monthly?'month':'day'} onChange={e=>onMonthly(e.target.value==='month')}>
        <option value="day">{tr("Daily")}</option>
        <option value="month">{tr("Monthly")}</option>
      </select></label>
      <label>{tr("Date")}<input type={monthly?'month':'date'} value={period} max={monthly?today.slice(0,7):today}
        onChange={e=>{if(e.target.value)onDate(e.target.value+(monthly?'-01':''));}}/></label>
    </div>
    <section className="panel stack">
      <h2>{tr("Sales TVA")}</h2>
      {!sales?<p role="status">{tr("Waiting for sales data…")}</p>:<>
        <dl className="detail">
          <dt>{tr("All sales (TTC)")}</dt><dd>{money(sales.reduce((sum,sale)=>sum+sale.total,0),business)}</dd>
          <dt>{tr("Tax-coded sales (HT)")}</dt><dd>{recorded.length?money(knownGross-vat,business):'—'}</dd>
          <dt>{tr("Recorded sales TVA")}</dt><dd>{recorded.length?money(vat,business):'—'}</dd>
          <dt>{tr("Sales lines without a TVA rate")}</dt><dd>{new Intl.NumberFormat(language()).format(lines.length-recorded.length)}</dd>
        </dl>
        <button disabled={!lines.length} onClick={download}>{tr("Export sales CSV")}</button>
      </>}
      <p className="quiet">{tr("Sales report only. Supplier TVA, expenses and filings are outside this report.")}</p>
    </section>
  </div>;
}
