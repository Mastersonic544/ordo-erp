import {useEffect,useRef,useState} from 'react';
import {tr} from './language';
import {deliverPdf,printPage} from './pdfDelivery';
import type {Business} from './model';
import {BarcodeLabel,barcodeIssue,labelBusiness,renderBarcodeLabelCanvas,useBarcodeTemplate,barcodeFormats,type BarcodeFormat} from './BarcodeLabel';
import './barcode.css';

function Camera(){
  return <svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true"><path d="M3 6h4l2-3h6l2 3h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg>;
}
function Printer(){
  return <svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z M17 12h.01"/></svg>;
}
function Pen(){
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.83 2.83 0 0 0-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>;
}

type PhoneScanner={scanBarcode?:()=>void;stopScan?:()=>void}|undefined;

export function Scanner({onFound,continuous=true,autoStart=false}:{onFound:(value:string)=>boolean|void;continuous?:boolean;autoStart?:boolean}){
  const [active,start]=useState(false),[error,fail]=useState(false),[status,setStatus]=useState('');
  const video=useRef<HTMLVideoElement>(null),handler=useRef(onFound),last=useRef<{code:string;at:number}|undefined>(undefined);
  handler.current=onFound;
  const native=(window as Window&{OrdoPhone?:{scanBarcode?:()=>void;stopScan?:()=>void}}).OrdoPhone as PhoneScanner;
  useEffect(()=>{
    if(!autoStart)return;
    if(native?.scanBarcode){native.scanBarcode();start(true);}
    else start(true);
  },[autoStart,native]);
  useEffect(()=>{
    if(!active)return;
    let stopped=false,stop:(()=>void)|undefined;
    function found(code:string){
      const value=code.trim();
      if(stopped||!value)return;
      const now=Date.now();
      if(last.current?.code===value&&now-last.current.at<1400)return;
      last.current={code:value,at:now};
      const recognized=handler.current(value)!==false;
      if(!recognized){
        setStatus(tr('Label not recognized. Keep scanning…'));
        return;
      }
      setStatus(tr('Label recognized. Ready for the next one.'));
      if(!continuous){
        stopped=true;
        start(false);
        native?.stopScan?.();
      }
    }
    function receive(e:Event){found((e as CustomEvent<string>).detail);}
    if(native?.scanBarcode)window.addEventListener('ordo:barcode',receive);
    else void (async()=>{
      try{
        const {BrowserMultiFormatReader}=await import('@zxing/browser');
        if(stopped||!video.current)return;
        const controls=await new BrowserMultiFormatReader().decodeFromConstraints(
          {video:{facingMode:{ideal:'environment'}},audio:false},video.current,result=>{if(result)found(result.getText());});
        stop=()=>controls.stop();
        if(stopped)stop();
      }catch{if(!stopped){start(false);fail(true);}}
    })();
    return ()=>{stopped=true;stop?.();window.removeEventListener('ordo:barcode',receive);};
  },[active,native,continuous]);
  useEffect(()=>{
    if(active||native?.scanBarcode)return;
    video.current && (video.current.srcObject=null);
  },[active,native]);
  function toggle(){
    const next=!active;
    fail(false);setStatus('');
    if(!next)last.current=undefined;
    start(next);
    if(next)native?.scanBarcode?.();
    else native?.stopScan?.();
  }
  return <div className={'barcode-scan'+(active?' scanning':'')}>
    <button type="button" onClick={toggle}><Camera/> {tr(active?'Close scanner':'Scan barcode')}</button>
    {active&&!native?.scanBarcode&&<video autoPlay playsInline muted ref={video}/>}
    {active&&<p className="scan-status" role="status">{status||tr('Scanning… point the camera at a label.')}</p>}
    {error&&<p role="alert">{tr('Camera unavailable. Enter the barcode manually.')}</p>}
  </div>;
}

type LabelProps={initial?:string;suggested?:string;preview?:boolean;itemName?:string;priceLabel?:string;reference?:string;bid:string;business:Business;storeName?:string};
const cleanText=(value:string)=>value.trim();

export function BarcodeField({initial='',suggested='',preview=false,itemName='',priceLabel='',reference='',bid,business,storeName}:LabelProps){
  const [typed,setCode]=useState(initial||undefined),[open,toggle]=useState(preview),[format,choose]=useState<BarcodeFormat>('CODE128');
  const code=typed??suggested;
  const template=useBarcodeTemplate(bid);
  const hasCode=code.trim().length>0;
  const issue=hasCode?barcodeIssue(code,format):'';
  const valid=hasCode&&!issue;
  const data={price:cleanText(priceLabel),code:cleanText(code),name:cleanText(itemName),reference:cleanText(reference)||cleanText(code),...labelBusiness(business,storeName),format};
  async function save(){
    if(!valid)return;
    const canvas=await renderBarcodeLabelCanvas(template,data);
    const {jsPDF}=await import('jspdf');
    const pdf=new jsPDF({orientation:template.width>=template.height?'landscape':'portrait',unit:'mm',format:[template.width,template.height]});
    pdf.addImage(canvas,'PNG',0,0,template.width,template.height);
    await deliverPdf(pdf,'ordo-barcode-label.pdf','save');
  }
  async function print(){
    if(!valid)return;
    const canvas=await renderBarcodeLabelCanvas(template,data);
    const img=document.createElement('img');
    img.className='barcode-paper';
    img.style.width=template.width+'mm';img.style.height=template.height+'mm';
    const page=document.createElement('style');
    page.textContent='@page{size:'+template.width+'mm '+template.height+'mm;margin:0}';
    img.onload=()=>{
      document.head.append(page);
      document.body.append(img);
      // Phones never report afterprint, and a label left on the page would be printed instead of the next receipt.
      const clear=()=>{img.remove();page.remove();};
      window.addEventListener('afterprint',clear,{once:true});
      window.addEventListener('pointerdown',clear,{once:true});
      printPage();
    };
    img.src=canvas.toDataURL('image/png');
  }
  return <div className="barcode-field">
    {!preview&&<div className="barcode-entry"><label>{tr('Barcode')}<input name="barcode" value={code} maxLength={80} pattern={String.raw`[A-Za-z0-9_\-]+`} onFocus={e=>e.target.select()} onChange={e=>setCode(e.target.value.trim())}/></label>
      <div className="barcode-entry-actions">
        {hasCode?<button type="button" className="barcode-print-icon" title={tr('Print label')} aria-label={tr('Print label')} onClick={()=>{if(valid)void print();else toggle(true);}}><Printer/></button>:
          <button type="button" title={tr('Barcode tools')} aria-label={tr('Barcode tools')} aria-expanded={open} onClick={()=>toggle(!open)}><Camera/></button>}
        {hasCode&&<button type="button" className="barcode-tools-toggle" title={tr('Barcode tools')} aria-label={tr('Barcode tools')} aria-expanded={open} onClick={()=>toggle(!open)}>⋯</button>}
      </div>
    </div>}
    {hasCode&&<div className="barcode-label-box">
      <BarcodeLabel template={template} data={data}/>
      <a className="barcode-edit-pen" href="#/barcode-studio" title={tr('Edit barcode layout')} aria-label={tr('Edit barcode layout')}><Pen/></a>
    </div>}
    {open&&<div className="barcode-tools">
      {!preview&&<Scanner autoStart continuous={false} onFound={value=>{const clean=value.replace(/[^A-Za-z0-9_-]/g,'').slice(0,80);setCode(clean);return true;}}/>}
      <div className="row wrap">{barcodeFormats.map((f,i)=><button type="button" key={f} aria-pressed={f===format} onClick={()=>choose(f)}>{['Code 128','Code 39','EAN-13'][i]}</button>)}</div>
      {valid?<><div className="row wrap"><button type="button" onClick={()=>void print()}>{tr('Print label')}</button><button type="button" onClick={()=>void save()}>{tr('Save PDF')}</button></div></>:
      <small>{tr(!hasCode?'Enter or scan a barcode':issue||'Invalid barcode')}</small>}
    </div>}
  </div>;
}
