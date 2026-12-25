import {useState} from 'react';
import {Timestamp} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {type Session} from '../../../packages/contracts/ui';
import {splitVat} from '../../../packages/contracts/vat';
import type {Sale} from '../../../packages/contracts/model';
import {BillDocument,type BillData} from '../../../packages/contracts/Bill';
import {billElementLabels,billSizeKeys,billSizes,billThemePresets,defaultBillTemplate,defaultElement,parseBillTemplate,serializeBillTemplate,type BillElementType,type BillSize,type BillTemplate} from '../../../packages/contracts/billDefaults';
import {TemplateStudio} from './TemplateStudio';

function sampleData(session:Session):BillData{
  const {business}=session;
  const factor=10**business.exponent;
  const first=12*factor, second=Math.round(8.5*factor);
  const rate=1900;
  const line1={product:'sample_coffee',name:'House coffee',quantity:2,price:first,productVersion:1,low:false,vatRateBps:rate,vatAmount:splitVat(first*2,'taxIncluded',rate).vat};
  const line2={product:'sample_cake',name:'Almond cake',quantity:1,price:second,productVersion:1,low:false,vatRateBps:rate,vatAmount:splitVat(second,'taxIncluded',rate).vat};
  const total=first*2+second;
  const sale:Sale={
    id:'sample0001',actor:'cashier',register:'01',product:line1.product,name:line1.name,quantity:line1.quantity,price:line1.price,
    total,currency:business.currency,productVersion:1,method:'cash',received:total+5*factor,low:false,
    customer:'Walk-in customer',lines:[line1,line2],createdAt:Timestamp.now(),
  };
  return {business,sale,amountPaid:total,storeName:business.storeName};
}

export function BillStudio({session,online}:{session:Session;online:boolean}){
  const [size,setSize]=useState<BillSize>('small');
  return <TemplateStudio<BillTemplate> key={size} session={session} online={online} collection="billTemplates" docId={size}
    parse={data=>parseBillTemplate(size,data)} serialize={serializeBillTemplate} reset={()=>defaultBillTemplate(size)}
    newElement={type=>defaultElement(size,type as BillElementType)} labels={billElementLabels} presets={billThemePresets}
    size={()=>({width:billSizes[size].width,maxY:600})} defaults={{align:'left',fontSize:size==='large'?11:size==='medium'?8.4:7}}
    texts={{
      title:'Bill creation studio',intro:'Design the printed bill for each format. Changes apply to new printouts immediately after saving.',
      drag:'Select an element to edit it. Drag elements on the bill to move them.',
      tokens:'Tokens: {business} {store} {receipt} {date} {customer} {total} {paid} {register}',
      note:'The receipt logo from Business settings is used automatically by the Logo element.',
      save:'Save bill format',saved:'Bill format saved.',failed:'Bill format could not be saved.',denied:'Only owners and managers can edit bill formats.',
    }}
    tabs={<div className="module-actions bill-size-tabs">
      {billSizeKeys.map(key=><button key={key} type="button" aria-pressed={size===key} className={size===key?'selected':''} onClick={()=>setSize(key)}>
        {tr(billSizes[key].label)} <small>{billSizes[key].paper}</small>
      </button>)}
    </div>}
    preview={(template,editing)=><BillDocument data={sampleData(session)} size={size} template={template} {...editing}/>}/>;
}
