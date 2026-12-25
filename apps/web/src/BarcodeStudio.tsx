import {useRef} from 'react';
import {tr} from '../../../packages/contracts/language';
import {type Session} from '../../../packages/contracts/ui';
import {money} from '../../../packages/contracts/model';
import {BarcodeLabel,barcodeColor,labelBusiness} from '../../../packages/contracts/BarcodeLabel';
import {
  barcodeElementLabels,barcodeMaxSize,barcodeMinSize,barcodeThemePresets,defaultBarcodeElement,defaultBarcodeTemplate,
  parseBarcodeTemplate,serializeBarcodeTemplate,type BarcodeElement,type BarcodeElementType,type BarcodeTemplate,
} from '../../../packages/contracts/barcodeDefaults';
import {NumberField,TemplateStudio} from './TemplateStudio';

function LabelSize({template,change}:{template:BarcodeTemplate;change:(next:(value:BarcodeTemplate)=>BarcodeTemplate)=>void}){
  // Refit from the layout as it was when the field was entered, so passing through "15" on the way to "150" loses nothing.
  const before=useRef(template.elements);
  const resize=(patch:{width?:number;height?:number})=>change(value=>{
    const next={...value,...patch};
    return {...next,elements:before.current.map(element=>{
      const x=Math.min(element.x,next.width-4),y=Math.min(element.y,next.height-2);
      // Scanners need blank space beside the bars, so what no longer fits keeps a right margin.
      const w=x+element.w>next.width?Math.max(4,next.width-x-Math.min(x,3)):element.w;
      return {...element,x,y,w,...(element.h===undefined?{}:{h:Math.max(2,Math.min(element.h,next.height-y))})};
    })};
  });
  return <div className="bill-number-grid barcode-dimensions" onFocus={()=>{before.current=template.elements;}}>
    <NumberField label={tr('Label width (mm)')} min={barcodeMinSize} max={barcodeMaxSize} value={template.width} onChange={width=>resize({width})}/>
    <NumberField label={tr('Label height (mm)')} min={barcodeMinSize} max={barcodeMaxSize} value={template.height} onChange={height=>resize({height})}/>
  </div>;
}

export function BarcodeStudio({session,online}:{session:Session;online:boolean}){
  const {business}=session;
  const sample={
    price:money(Math.round(12.5*10**business.exponent),business),code:'ORDO12345678',name:'House coffee',reference:'COFFEE-01',
    ...labelBusiness(business),format:'CODE128' as const,
  };
  return <TemplateStudio<BarcodeTemplate> className="barcode-studio" session={session} online={online} collection="barcodeTemplates" docId="label"
    parse={parseBarcodeTemplate} serialize={serializeBarcodeTemplate} reset={defaultBarcodeTemplate}
    newElement={(type,template)=>defaultBarcodeElement(type as BarcodeElementType,template)} labels={barcodeElementLabels} presets={barcodeThemePresets}
    size={({width,height})=>({width,maxY:height-2})}
    defaults={{align:'center',fontSize:7,color:(element,theme)=>barcodeColor(element as BarcodeElement,theme)}}
    heights={{barcode:{label:'Barcode height (mm)',value:12},logo:{label:'Logo height (mm)',value:8}}}
    texts={{
      title:'Barcode creation studio',intro:'Design the printed barcode label. Changes apply to every label immediately after saving.',
      drag:'Select an element to edit it. Drag elements on the label to move them.',
      tokens:'Tokens: {name} {price} {code} {reference} {business} {store}',
      note:'Click the pen on any barcode label to edit its layout. The default label size is 40 mm × 30 mm.',
      save:'Save barcode layout',saved:'Barcode layout saved.',failed:'Barcode layout could not be saved.',denied:'Only owners and managers can edit barcode layouts.',
    }}
    toolbar={(template,change)=><LabelSize template={template} change={change}/>}
    preview={(template,editing)=><BarcodeLabel template={template} data={sample} {...editing}/>}/>;
}
