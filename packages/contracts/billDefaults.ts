export type BillSize='small'|'medium'|'large';
export type BillFont='sans'|'serif'|'mono';
export type BillAlign='left'|'center'|'right';
export type BillElementType='logo'|'business'|'store'|'receipt'|'customer'|'items'|'totals'|'payment'|'text'|'divider';
export type TemplateElement<Type extends string=string>={
  id:string;type:Type;x:number;y:number;w:number;h?:number;
  fontSize?:number;align?:BillAlign;bold?:boolean;color?:string;text?:string;visible?:boolean;
};
export type BillElement=TemplateElement<BillElementType>;
export type BillTheme={accent:string;text:string;background:string;font:BillFont;border:boolean};
export const fontFor=(font:BillFont)=>
  font==='serif'?'Georgia, "Times New Roman", serif':font==='mono'?'ui-monospace, Consolas, monospace':'Segoe UI, Arial, sans-serif';
export type BillTemplate={size:BillSize;name:string;theme:BillTheme;elements:BillElement[]};
export type BillDoc={size:BillSize;name:string;json:string;updatedAt?:unknown;updatedBy?:string};

export const billSizes:Record<BillSize,{label:string;paper:string;width:number;minHeight:number}>={
  small:{label:'Small',paper:'58 mm',width:54,minHeight:110},
  medium:{label:'Medium',paper:'80 mm',width:76,minHeight:140},
  large:{label:'Large',paper:'A4',width:206,minHeight:293},
};
export const billSizeKeys:BillSize[]=['small','medium','large'];

export const billElementLabels:Record<BillElementType,string>={
  logo:'Logo',business:'Business name',store:'Store line',receipt:'Receipt reference',
  customer:'Customer',items:'Items table',totals:'Totals',payment:'Payment details',
  text:'Custom text',divider:'Divider line',
};

export const billThemePresets:Record<string,{label:string;theme:BillTheme}>={
  classic:{label:'Classic',theme:{accent:'#087a64',text:'#111715',background:'#ffffff',font:'sans',border:false}},
  minimal:{label:'Minimal',theme:{accent:'#111715',text:'#111715',background:'#ffffff',font:'sans',border:true}},
  elegant:{label:'Elegant',theme:{accent:'#8a6d3b',text:'#2b241b',background:'#fffdf8',font:'serif',border:true}},
  mono:{label:'Mono',theme:{accent:'#111715',text:'#111715',background:'#ffffff',font:'mono',border:true}},
  bold:{label:'Bold',theme:{accent:'#b42318',text:'#111715',background:'#ffffff',font:'sans',border:true}},
};

export function defaultBillTemplate(size:BillSize):BillTemplate{
  const classic={...billThemePresets.classic.theme};
  if(size==='small')return {
    size,name:'Small receipt',theme:classic,elements:[
      {id:'logo',type:'logo',x:3,y:3,w:16,align:'left'},
      {id:'business',type:'business',x:21,y:3,w:30,fontSize:11,bold:true},
      {id:'store',type:'store',x:21,y:9,w:30,fontSize:6.2},
      {id:'divider',type:'divider',x:3,y:16,w:48},
      {id:'receipt',type:'receipt',x:3,y:19,w:48,fontSize:6.6},
      {id:'customer',type:'customer',x:3,y:29,w:48,fontSize:6.8},
      {id:'items',type:'items',x:3,y:38,w:48,fontSize:6.8},
      {id:'totals',type:'totals',x:3,y:62,w:48,fontSize:8},
      {id:'payment',type:'payment',x:3,y:86,w:48,fontSize:6.8},
      {id:'footer',type:'text',x:3,y:108,w:48,fontSize:7,align:'center',text:'Thank you for your purchase!'},
    ],
  };
  if(size==='medium')return {
    size,name:'Medium receipt',theme:classic,elements:[
      {id:'logo',type:'logo',x:4,y:4,w:20,align:'left'},
      {id:'business',type:'business',x:27,y:4,w:45,fontSize:14,bold:true},
      {id:'store',type:'store',x:27,y:12,w:45,fontSize:7.5},
      {id:'divider',type:'divider',x:4,y:21,w:68},
      {id:'receipt',type:'receipt',x:4,y:25,w:68,fontSize:8},
      {id:'customer',type:'customer',x:4,y:38,w:68,fontSize:8.2},
      {id:'items',type:'items',x:4,y:49,w:68,fontSize:8.2},
      {id:'totals',type:'totals',x:4,y:84,w:68,fontSize:9.5},
      {id:'payment',type:'payment',x:4,y:112,w:68,fontSize:8.2},
      {id:'footer',type:'text',x:4,y:138,w:68,fontSize:8.5,align:'center',text:'Thank you for your purchase!'},
    ],
  };
  return {
    size,name:'Large bill',theme:classic,elements:[
      {id:'logo',type:'logo',x:10,y:10,w:32,align:'left'},
      {id:'business',type:'business',x:48,y:10,w:100,fontSize:24,bold:true},
      {id:'store',type:'store',x:48,y:24,w:100,fontSize:11},
      {id:'receipt',type:'receipt',x:150,y:10,w:46,fontSize:10.5,align:'right'},
      {id:'divider',type:'divider',x:10,y:38,w:186},
      {id:'customer',type:'customer',x:10,y:44,w:186,fontSize:11},
      {id:'items',type:'items',x:10,y:58,w:186,fontSize:11},
      {id:'totals',type:'totals',x:118,y:206,w:78,fontSize:11},
      {id:'payment',type:'payment',x:118,y:240,w:78,fontSize:10},
      {id:'footer',type:'text',x:10,y:274,w:186,fontSize:10,align:'center',text:'Thank you for your purchase!'},
    ],
  };
}

export function defaultElement(size:BillSize,type:BillElementType):BillElement{
  const width=billSizes[size].width;
  const base:BillElement={id:crypto.randomUUID().slice(0,8),type,x:Math.min(4,width*0.08),y:10,w:width-Math.min(8,width*0.16),fontSize:size==='large'?11:size==='medium'?8.4:7.4};
  if(type==='text')return {...base,text:'Custom text',align:'left',y:150};
  if(type==='divider')return {...base,y:150};
  if(type==='logo')return {...base,w:Math.min(28,width*0.4),y:10};
  if(type==='business')return {...base,bold:true,fontSize:size==='large'?22:size==='medium'?14:11,y:10};
  if(type==='items')return {...base,y:size==='large'?90:48};
  if(type==='totals')return {...base,y:size==='large'?220:92};
  if(type==='payment')return {...base,y:size==='large'?252:116};
  return base;
}

export const billElementTypes=Object.keys(billElementLabels) as BillElementType[];
export const clampNumber=(value:unknown,min:number,max:number,fallback:number)=>{
  const number=typeof value==='number'&&Number.isFinite(value)?value:fallback;
  return Math.max(min,Math.min(max,Math.round(number*10)/10));
};
// Templates are stored JSON, so bills and barcode labels both read elements back through this check.
export function normalizeElements<Type extends string>(value:unknown,types:readonly Type[],width:number,maxY:number,align:BillAlign){
  if(!Array.isArray(value))return [];
  return value.slice(0,40).flatMap((entry,index):TemplateElement<Type>[]=>{
    const raw=(entry??{}) as Record<string,unknown>;
    const type=raw.type as Type;
    if(!types.includes(type))return [];
    const x=clampNumber(raw.x,0,width-4,Math.min(4,width-4));
    return [{
      id:typeof raw.id==='string'&&raw.id?raw.id.slice(0,40):'el'+index,
      type,x,y:clampNumber(raw.y,0,maxY,2),w:clampNumber(raw.w,4,width-x,width-x),
      ...(raw.h===undefined?{}:{h:clampNumber(raw.h,2,200,12)}),
      fontSize:raw.fontSize===undefined?undefined:clampNumber(raw.fontSize,4,48,8),
      align:raw.align==='left'||raw.align==='center'||raw.align==='right'?raw.align:align,
      ...(raw.bold===true?{bold:true}:{}),
      ...(typeof raw.color==='string'&&raw.color?{color:raw.color.slice(0,32)}:{}),
      ...(typeof raw.text==='string'?{text:raw.text.slice(0,280)}:{}),
      ...(raw.visible===false?{visible:false}:{}),
    }];
  });
}
export function normalizeTheme(value:Partial<BillTheme>|undefined,fallback:BillTheme):BillTheme{
  const theme={...fallback,...value};
  return ['sans','serif','mono'].includes(theme.font)?theme:{...theme,font:'sans'};
}
export function parseBillTemplate(size:BillSize,data?:Partial<BillDoc>|null):BillTemplate{
  if(!data)return defaultBillTemplate(size);
  try{
    const parsed=JSON.parse(data.json??'') as {theme?:Partial<BillTheme>;elements?:unknown[]};
    const fallback=defaultBillTemplate(size);
    const theme=normalizeTheme(parsed.theme,fallback.theme);
    const elements=normalizeElements(parsed.elements,billElementTypes,billSizes[size].width,600,'left');
    return {size,name:typeof data.name==='string'&&data.name.trim()?data.name.trim().slice(0,60):fallback.name,theme,elements:elements.length?elements:fallback.elements};
  }catch{return defaultBillTemplate(size);}
}
export function serializeBillTemplate(template:BillTemplate){
  return {size:template.size,name:template.name.trim().slice(0,60)||billSizes[template.size].label+' bill',
    json:JSON.stringify({theme:template.theme,elements:template.elements})};
}
