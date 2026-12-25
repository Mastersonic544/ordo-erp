import {billThemePresets,clampNumber,normalizeElements,normalizeTheme,type BillTheme,type TemplateElement} from './billDefaults';

export type BarcodeElementType='price'|'barcode'|'code'|'reference'|'name'|'logo'|'business'|'store'|'text'|'divider';
export type BarcodeElement=TemplateElement<BarcodeElementType>;
export type BarcodeTemplate={name:string;width:number;height:number;theme:BillTheme;elements:BarcodeElement[]};
export type BarcodeDoc={name:string;width:number;height:number;json:string;updatedAt?:unknown;updatedBy?:string};

export const barcodeDefaultSize={width:40,height:30} as const;
export const barcodeMinSize=15,barcodeMaxSize=200;
export const barcodeElementLabels:Record<BarcodeElementType,string>={
  price:'Price',barcode:'Barcode',code:'Code numbers',reference:'Item reference',name:'Item name',
  logo:'Logo',business:'Business name',store:'Store line',text:'Custom text',divider:'Divider line',
};
export const barcodeElementTypes=Object.keys(barcodeElementLabels) as BarcodeElementType[];

export const barcodeThemePresets:typeof billThemePresets={
  ...billThemePresets,classic:{label:'Classic',theme:{...billThemePresets.classic.theme,accent:'#0b5f4f'}},
};

export function defaultBarcodeTemplate():BarcodeTemplate{
  const {width,height}=barcodeDefaultSize;
  return {
    name:'Standard label',width,height,theme:{...barcodeThemePresets.classic.theme},
    elements:[
      {id:'price',type:'price',x:2,y:2,w:width-4,fontSize:11,align:'center',bold:true},
      {id:'barcode',type:'barcode',x:3,y:8,w:width-6,h:13},
      {id:'code',type:'code',x:2,y:21.5,w:width-4,fontSize:7,align:'center'},
      {id:'reference',type:'reference',x:2,y:25.5,w:width-4,fontSize:6.5,align:'center'},
    ],
  };
}

export function defaultBarcodeElement(type:BarcodeElementType,{width,height}:BarcodeTemplate):BarcodeElement{
  const base:BarcodeElement={id:crypto.randomUUID().slice(0,8),type,x:2,y:2,w:width-4,fontSize:7,align:'center'};
  if(type==='price')return {...base,fontSize:11,bold:true};
  if(type==='barcode')return {...base,x:3,y:8,w:width-6,h:Math.min(13,Math.max(6,height-10))};
  if(type==='code')return {...base,y:Math.max(2,height-8)};
  if(type==='reference')return {...base,y:Math.max(2,height-4.5),fontSize:6.5};
  if(type==='logo')return {...base,w:Math.min(10,width-4),h:Math.min(8,height-4)};
  if(type==='business')return {...base,bold:true};
  if(type==='text')return {...base,text:'Custom text',y:Math.max(2,height/2-2)};
  if(type==='divider')return {...base,y:height/2};
  return base;
}

const labelSide=(value:unknown,fallback:number)=>clampNumber(value,barcodeMinSize,barcodeMaxSize,fallback);

export function parseBarcodeTemplate(data?:Partial<BarcodeDoc>|null):BarcodeTemplate{
  const fallback=defaultBarcodeTemplate();
  if(!data)return fallback;
  try{
    const parsed=JSON.parse(data.json??'') as {theme?:Partial<BillTheme>;elements?:unknown[]};
    const width=labelSide(data.width,fallback.width),height=labelSide(data.height,fallback.height);
    const elements=normalizeElements(parsed.elements,barcodeElementTypes,width,height,'center');
    return {
      name:typeof data.name==='string'&&data.name.trim()?data.name.trim().slice(0,60):fallback.name,
      width,height,theme:normalizeTheme(parsed.theme,fallback.theme),elements:elements.length?elements:fallback.elements,
    };
  }catch{return fallback;}
}

export function serializeBarcodeTemplate(template:BarcodeTemplate){
  return {
    name:template.name.trim().slice(0,60)||'Standard label',
    width:labelSide(template.width,barcodeDefaultSize.width),
    height:labelSide(template.height,barcodeDefaultSize.height),
    json:JSON.stringify({theme:template.theme,elements:template.elements}),
  };
}
