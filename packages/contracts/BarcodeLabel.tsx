import {useEffect,useRef,useState,type CSSProperties,type PointerEvent as ReactPointerEvent} from 'react';
import JsBarcode from 'jsbarcode';
import {onSnapshot} from 'firebase/firestore';
import mark from '../../assets/brand/ordo-mark.png?inline';
import {tr} from './language';
import {db} from './ui';
import {storeDoc,type Business} from './model';
import {fontFor} from './billDefaults';
import {parseBarcodeTemplate,type BarcodeDoc,type BarcodeElement,type BarcodeTemplate} from './barcodeDefaults';
import './barcode.css';

export const barcodeFormats=['CODE128','CODE39','EAN13'] as const;
export type BarcodeFormat=(typeof barcodeFormats)[number];
export type BarcodeLabelData={price:string;code:string;name:string;reference:string;business:string;store:string;logo:string;format:BarcodeFormat};
export const labelBusiness=(business:Business,storeName=business.storeName)=>({business:business.name,store:storeName,logo:business.receiptLogo||mark});

function ean13Valid(code:string){
  if(!/^\d{13}$/.test(code))return false;
  let sum=0;
  for(let i=0;i<12;i++)sum+=Number(code[i])*(i%2?3:1);
  return (10-sum%10)%10===Number(code[12]);
}

export function barcodeIssue(code:string,format:BarcodeFormat){
  const value=code.trim();
  if(!value)return 'Enter or scan a barcode';
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(value))return 'Invalid barcode';
  if(format==='EAN13'&&!ean13Valid(value))return 'Use 13 digits with a valid check digit';
  if(format==='CODE39'&&!/^[A-Z0-9-]+$/.test(value))return 'Use uppercase letters, digits or hyphens';
  return '';
}

export function useBarcodeTemplate(bid?:string){
  const [template,setTemplate]=useState<BarcodeTemplate>(()=>parseBarcodeTemplate(undefined));
  useEffect(()=>{
    setTemplate(parseBarcodeTemplate(undefined));
    if(!bid)return;
    return onSnapshot(storeDoc(db,bid,'barcodeTemplates','label'),snapshot=>{
      setTemplate(parseBarcodeTemplate(snapshot.data() as Partial<BarcodeDoc>|undefined));
    },()=>setTemplate(parseBarcodeTemplate(undefined)));
  },[bid]);
  return template;
}

function labelText(element:BarcodeElement,data:BarcodeLabelData){
  if(element.type==='text')return (element.text??'').replace(/\{(price|code|name|reference|business|store)\}/g,(_,key:'price')=>data[key]);
  return element.type==='barcode'||element.type==='logo'||element.type==='divider'?'':data[element.type];
}
export const barcodeColor=(element:BarcodeElement,theme:BarcodeTemplate['theme'])=>
  element.color??(element.type==='barcode'?'#000000':element.type==='price'||element.type==='divider'?theme.accent:theme.text);
const heightFor=(element:BarcodeElement)=>element.h??(element.type==='logo'?8:12);

function BarcodeGraphic({code,format,color}:{code:string;format:BarcodeFormat;color:string}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [invalid,setInvalid]=useState(false);
  useEffect(()=>{
    const target=canvas.current;
    if(!target)return;
    const context=target.getContext('2d');
    context?.clearRect(0,0,target.width,target.height);
    try{
      if(barcodeIssue(code,format))throw Error();
      JsBarcode(target,code,{format,lineColor:color,width:2,height:110,displayValue:false,margin:0});
      setInvalid(false);
    }catch{setInvalid(true);}
  },[code,format,color]);
  return <>
    <canvas ref={canvas} className="barcode-graphic" style={{display:invalid?'none':'block'}} aria-hidden="true"/>
    {invalid&&<span className="barcode-graphic-invalid" aria-hidden="true">BARCODE</span>}
  </>;
}

export function BarcodeLabel({template,data,editing=false,selectedId,onSelect,onPointerDown}:{
  template:BarcodeTemplate;data:BarcodeLabelData;editing?:boolean;selectedId?:string;
  onSelect?:(id:string)=>void;onPointerDown?:(event:ReactPointerEvent<HTMLDivElement>,element:BarcodeElement)=>void;
}){
  const {width,height,theme}=template;
  const elements=template.elements.filter(element=>editing||element.visible!==false);
  const style={
    width:width+'mm',height:height+'mm',background:theme.background,color:theme.text,
    fontFamily:fontFor(theme.font),'--label-accent':theme.accent,
  } as CSSProperties;
  function content(element:BarcodeElement){
    const color=barcodeColor(element,theme);
    if(element.type==='barcode')return <BarcodeGraphic code={data.code} format={data.format} color={color}/>;
    if(element.type==='logo')return <img className="barcode-logo" src={data.logo} alt="" draggable={false} style={{objectPosition:element.align??'center'}}/>;
    if(element.type==='divider')return <div className="barcode-divider" style={{borderColor:color}}/>;
    return <div className={'barcode-el-text'+(element.type==='text'?' barcode-el-wrap':'')}
      style={{fontSize:(element.fontSize??7)+'pt',textAlign:element.align??'center',fontWeight:element.bold?700:400,color}}>{labelText(element,data)}</div>;
  }
  return <article className={'barcode-label'+(theme.border?' barcode-label-bordered':'')+(editing?' barcode-label-editing':'')} style={style}>
    {elements.map(element=>{
      const selected=editing&&selectedId===element.id;
      return <div key={element.id} data-barcode-element={element.id}
        className={'barcode-el barcode-el-'+element.type+(selected?' selected':'')+(editing&&element.visible===false?' barcode-el-hidden':'')}
        style={{position:'absolute',left:element.x+'mm',top:element.y+'mm',width:element.w+'mm',
          ...(element.type==='barcode'||element.type==='logo'?{height:heightFor(element)+'mm'}:{}),
          ...(editing?{cursor:'grab'}:{})}}
        onClick={editing?(event=>{event.stopPropagation();onSelect?.(element.id);}):undefined}
        onPointerDown={editing&&onPointerDown?(event=>{event.stopPropagation();onPointerDown(event,element);}):undefined}>
        {content(element)}
        {editing&&<span className="barcode-el-tag">{tr('Drag')}</span>}
      </div>;
    })}
  </article>;
}

function fitText(context:CanvasRenderingContext2D,text:string,maxWidth:number){
  if(context.measureText(text).width<=maxWidth||text.length<2)return text;
  let low=1,high=text.length;
  while(low<high){
    const mid=Math.ceil((low+high)/2);
    if(context.measureText(text.slice(0,mid)+'…').width<=maxWidth)low=mid;
    else high=mid-1;
  }
  return text.slice(0,low)+'…';
}

// Same wrapping as the on-screen custom text: typed line breaks first, then whole words.
function wrapText(context:CanvasRenderingContext2D,text:string,maxWidth:number){
  return text.split('\n').flatMap(paragraph=>{
    const lines=[''];
    for(const word of paragraph.split(' ')){
      const last=lines.length-1,next=lines[last]?lines[last]+' '+word:word;
      if(lines[last]&&context.measureText(next).width>maxWidth)lines.push(word);
      else lines[last]=next;
    }
    return lines;
  });
}

async function loadImage(src:string){
  const image=new Image();
  image.src=src;
  await image.decode();
  return image;
}

export async function renderBarcodeLabelCanvas(template:BarcodeTemplate,data:BarcodeLabelData,scale=24){
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(template.width*scale));
  canvas.height=Math.max(1,Math.round(template.height*scale));
  const ctx=canvas.getContext('2d');
  if(!ctx)return canvas;
  const {theme}=template;
  ctx.fillStyle=theme.background;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.textBaseline='top';
  for(const element of template.elements){
    if(element.visible===false)continue;
    const x=element.x*scale,y=element.y*scale,w=element.w*scale,h=heightFor(element)*scale;
    const color=barcodeColor(element,theme),align=element.align??'center';
    const position=align==='left'?0:align==='right'?1:0.5;
    if(element.type==='barcode'){
      try{
        if(barcodeIssue(data.code,data.format))throw Error();
        const source=document.createElement('canvas');
        JsBarcode(source,data.code,{format:data.format,lineColor:color,width:2,height:120,displayValue:false,margin:0});
        const previous=ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled=false;
        ctx.drawImage(source,x,y,w,h);
        ctx.imageSmoothingEnabled=previous;
      }catch{
        ctx.fillStyle=color;ctx.font='700 '+Math.round(2.4*scale)+'px '+fontFor(theme.font);
        ctx.textAlign='center';ctx.fillText('BARCODE',x+w/2,y+h/2);
      }
      continue;
    }
    if(element.type==='logo'){
      // A broken logo must not stop the label from printing.
      const image=await loadImage(data.logo).catch(()=>undefined);
      if(!image)continue;
      const fit=Math.min(w/image.width,h/image.height),width=image.width*fit,height=image.height*fit;
      ctx.drawImage(image,x+(w-width)*position,y+(h-height)/2,width,height);
      continue;
    }
    if(element.type==='divider'){
      ctx.strokeStyle=color;ctx.lineWidth=Math.max(1,0.25*scale);
      ctx.beginPath();ctx.moveTo(x,y+1.2*scale);ctx.lineTo(x+w,y+1.2*scale);ctx.stroke();
      continue;
    }
    const size=Math.max(1,(element.fontSize??7)*0.352778*scale);
    ctx.fillStyle=color;
    ctx.font=(element.bold?'700 ':'400 ')+size.toFixed(2)+'px '+fontFor(theme.font);
    ctx.textAlign=align;
    const text=labelText(element,data);
    (element.type==='text'?wrapText(ctx,text,w):[text]).forEach((line,index)=>
      ctx.fillText(fitText(ctx,line,w),x+w*position,y+index*size*1.18));
  }
  if(theme.border){
    ctx.strokeStyle=theme.accent;ctx.lineWidth=Math.max(1,0.35*scale);
    ctx.strokeRect(ctx.lineWidth/2,ctx.lineWidth/2,canvas.width-ctx.lineWidth,canvas.height-ctx.lineWidth);
  }
  return canvas;
}
