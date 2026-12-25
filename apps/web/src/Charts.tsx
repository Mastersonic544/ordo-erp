import {tr} from '../../../packages/contracts/language';

type Point={key:string;label:string;amount:number};
const palette=['#087e6c','#4055a0','#b46017','#9e3f71','#486635','#3a667f'];

// Days, hours or months without a sale count as zero, or the line would hide quiet periods.
export function fillGaps(rows:Point[]):Point[]{
  if(rows.length<2)return rows;
  const known=new Map(rows.map(row=>[row.key,row])),filled:Point[]=[],last=rows[rows.length-1].key;
  const next=(key:string)=>{
    if(/^\d\d:00$/.test(key))return String(Number(key.slice(0,2))+1).padStart(2,'0')+':00';
    const month=key.length===7,date=new Date(key+(month?'-01':'')+'T00:00:00Z');
    if(month)date.setUTCMonth(date.getUTCMonth()+1);else date.setUTCDate(date.getUTCDate()+1);
    return date.toISOString().slice(0,month?7:10);
  };
  for(let key=rows[0].key;key<=last&&filled.length<400;key=next(key))filled.push(known.get(key)??{key,label:key,amount:0});
  return filled;
}

export function LineChart({rows,format,label}:{rows:Point[];format:(amount:number)=>string;label:string}){
  const points=fillGaps(rows),top=Math.max(1,...points.map(row=>row.amount));
  const x=(index:number)=>points.length===1?50:100*index/(points.length-1),y=(amount:number)=>100-94*amount/top;
  const line=points.map((row,index)=>(index?'L':'M')+x(index)+' '+y(row.amount)).join(' ');
  const step=Math.max(1,Math.ceil(points.length/6));
  return <figure className="line-chart" aria-label={label}>
    <div className="line-chart-plot"><small className="line-chart-top">{format(top)}</small>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="line-chart-area" d={line+' L'+x(points.length-1)+' 100 L'+x(0)+' 100 Z'}/><path className="line-chart-line" d={line}/></svg>
      {points.map((row,index)=><span key={row.key} className="line-chart-point" style={{left:x(index)+'%',top:y(row.amount)+'%'}} title={row.label+' · '+format(row.amount)}/>)}</div>
    <div className="line-chart-labels" aria-hidden="true">{points.filter((_,index)=>index%step===0).map(row=><small key={row.key}>{row.label.length===10?row.label.slice(5):row.label}</small>)}</div>
  </figure>;
}

export function Donut({rows,format}:{rows:Point[];format:(amount:number)=>string}){
  const total=rows.reduce((sum,row)=>sum+row.amount,0);
  let used=0;
  return <div className="donut">
    <div className="donut-ring"><svg viewBox="0 0 42 42" aria-hidden="true">{rows.map((row,index)=>{
      const share=total?100*row.amount/total:0,offset=25-used;used+=share;
      return <circle key={row.key} cx="21" cy="21" r="15.915" fill="none" stroke={palette[index%palette.length]} strokeWidth="6" strokeDasharray={share+' '+(100-share)} strokeDashoffset={offset}/>;
    })}</svg><span><small>{tr('Total')}</small><strong>{format(total)}</strong></span></div>
    <ul className="donut-key">{rows.map((row,index)=><li key={row.key}><span style={{background:palette[index%palette.length]}}/>{row.label}
      <strong>{total?Math.round(100*row.amount/total):0}%<br/><small>{format(row.amount)}</small></strong></li>)}</ul>
  </div>;
}
