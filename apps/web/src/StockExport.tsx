import {useState} from 'react';
import {getDocFromServer} from 'firebase/firestore';
import {db} from '../../../packages/contracts/ui';
import {productReference,storeDoc,type Product,type Stock} from '../../../packages/contracts/model';
import {stockHeaders} from '../../../packages/contracts/inventory';
import {tr} from '../../../packages/contracts/language';

export function cell(value:string|number){
  let text=String(value);
  if(/^[\s]*[=+@-]/.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}
export async function stockCsv(products:Product[],stocks:Stock[],suppliers:Map<string,string>,bid:string,exponent:number){
  const comma=(1.1).toLocaleString().includes(','),separator=comma?';':',';
  const decimal=(n:number,digits:number)=>n.toFixed(digits).replace('.',comma?',':'.');
  const amount=(n:number)=>decimal(n/10**exponent,exponent);
  const inventory=new Map(stocks.map(s=>[s.id,s]));
  const order=new Intl.Collator('en',{numeric:true}),rows=[...products].sort((a,b)=>order.compare(productReference(a),productReference(b)));
  // Only literal digits may enter an Excel text expression.
  const codeCell=(code:string)=>/^\d+$/.test(code)?'"=""'+code+'"""':cell(code);
  const lines=[stockHeaders.join(separator)];
  for(let i=0;i<rows.length;i+=12){
    lines.push(...await Promise.all(rows.slice(i,i+12).map(async p=>{
      const s=inventory.get(p.id);
      const cost=s?.costRef?(await getDocFromServer(storeDoc(db,bid,'stockCosts',s.costRef))).data()?.unitCost:undefined;
      const fields=[p.name,p.category,suppliers.get(p.id)??'',p.price?amount(p.price):'',cost==null?'':amount(cost),
        decimal((p.vatRateBps??0)/100,2),s?.quantity??'',s?.threshold??''].map(cell);
      return [codeCell(productReference(p)),...fields,codeCell(p.barcode)].join(separator);
    })));
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
export function saveCsv(name:string,csv:string){
  const phone=(window as Window&{OrdoPhone?:{saveCsv?:(name:string,data:string)=>void}}).OrdoPhone;
  if(phone?.saveCsv&&csv.length<=8000000){phone.saveCsv(name,csv);return;}
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.download=name;a.href=url;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function StockExport({products,stocks,suppliers,bid,exponent,ready}:{
  products:Product[];stocks:Stock[];suppliers?:Map<string,string>;bid:string;exponent:number;ready:boolean;
}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  async function download(){
    if(!suppliers)return;
    setBusy(true);setError(false);
    try{
      const csv=await stockCsv(products,stocks,suppliers,bid,exponent);
      if(!('OrdoPhone' in window)&&navigator.share&&/Android|iPhone|iPad/i.test(navigator.userAgent)){
        const files=[new File([csv],'ordo-stock.csv',{type:'text/csv'})];
        if(navigator.canShare?.({files})){await navigator.share({files});return;}
      }
      saveCsv('ordo-stock.csv',csv);
    }catch{setError(true);}finally{setBusy(false);}
  }
  return <><button disabled={busy||!ready||!suppliers} onClick={()=>void download()}>{tr(busy?'Exporting…':'Export stock CSV')}</button>{error&&<span role="alert">{tr('Export failed. Try again.')}</span>}</>;
}
