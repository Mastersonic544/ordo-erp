import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type ReactNode} from 'react';
import {onSnapshot,serverTimestamp,setDoc,type DocumentData} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {db,Icon,type Session} from '../../../packages/contracts/ui';
import {storeDoc} from '../../../packages/contracts/model';
import {billThemePresets,type BillAlign,type BillTheme,type TemplateElement} from '../../../packages/contracts/billDefaults';
import './bill-studio.css';

type Template={name:string;theme:BillTheme;elements:TemplateElement[]};
type EditingProps={editing:true;selectedId?:string;onSelect:(id:string)=>void;onPointerDown:(event:ReactPointerEvent<HTMLDivElement>,element:TemplateElement)=>void};

// Keeps what is being typed until it is a valid value, so "60" is not clamped at the first digit.
export function NumberField({label,value,min,max,onChange}:{label:string;value:number;min:number;max:number;onChange:(value:number)=>void}){
  const [draft,setDraft]=useState<string>();
  return <label>{label}<input type="number" step="0.5" min={min} max={max} value={draft??value}
    onChange={event=>{
      setDraft(event.target.value);
      const next=event.target.valueAsNumber;
      if(next>=min&&next<=max)onChange(next);
    }}
    onBlur={event=>{
      const next=event.target.valueAsNumber;
      if(draft!==undefined&&Number.isFinite(next))onChange(Math.max(min,Math.min(max,next)));
      setDraft(undefined);
    }}/></label>;
}

// The one editor behind bills and barcode labels: a feature added here reaches both.
export function TemplateStudio<T extends Template>({session,online,collection,docId,parse,serialize,reset,newElement,labels,presets,size,defaults,heights={},texts,className='',tabs,toolbar,preview}:{
  session:Session;online:boolean;collection:'billTemplates'|'barcodeTemplates';docId:string;
  parse:(data:DocumentData|undefined)=>T;serialize:(template:T)=>DocumentData;reset:()=>T;newElement:(type:string,template:T)=>TemplateElement;
  labels:Record<string,string>;presets:typeof billThemePresets;size:(template:T)=>{width:number;maxY:number};
  defaults:{align:BillAlign;fontSize:number;color?:(element:TemplateElement,theme:BillTheme)=>string};
  heights?:Partial<Record<string,{label:string;value:number}>>;
  texts:{title:string;intro:string;drag:string;tokens:string;note:string;save:string;saved:string;failed:string;denied:string};
  className?:string;tabs?:ReactNode;toolbar?:(template:T,change:(next:(value:T)=>T)=>void)=>ReactNode;
  preview:(template:T,editing:EditingProps)=>ReactNode;
}){
  const {bid}=session;
  const allowed=session.member.role==='owner'||session.member.job==='manager';
  const [template,setTemplate]=useState<T>(reset);
  const [selectedId,setSelectedId]=useState<string>();
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  const canvas=useRef<HTMLDivElement>(null);
  const drag=useRef<{element:TemplateElement;startX:number;startY:number;mmPerPx:number}|null>(null);
  const [dragging,setDragging]=useState(false);
  const {width,maxY}=size(template);

  useEffect(()=>{
    setNotice('');setDirty(false);setSelectedId(undefined);
    return onSnapshot(storeDoc(db,bid,collection,docId),snapshot=>{setTemplate(parse(snapshot.data()));setDirty(false);},
      ()=>{setTemplate(reset());setDirty(false);});
  },[bid,collection,docId]);

  const change=(next:(value:T)=>T)=>{setTemplate(next);setDirty(true);setNotice('');};
  const changeElements=(next:(elements:TemplateElement[])=>TemplateElement[])=>change(value=>({...value,elements:next(value.elements)}));
  const patchElement=(id:string,patch:Partial<TemplateElement>)=>changeElements(elements=>elements.map(element=>element.id===id?{...element,...patch}:element));

  useEffect(()=>{
    if(!dragging)return;
    const snap=(value:number,max:number)=>Math.max(0,Math.min(max,Math.round(value*2)/2));
    const move=(event:PointerEvent)=>{
      const current=drag.current;if(!current)return;
      const {element,startX,startY,mmPerPx}=current;
      const x=snap(element.x+(event.clientX-startX)*mmPerPx,width-4);
      // Narrowing from the starting width keeps the element on the paper and matches what is stored.
      patchElement(element.id,{x,y:snap(element.y+(event.clientY-startY)*mmPerPx,maxY),w:Math.min(element.w,width-x)});
    };
    const stop=()=>{drag.current=null;setDragging(false);};
    window.addEventListener('pointermove',move);
    window.addEventListener('pointerup',stop);
    window.addEventListener('pointercancel',stop);
    return ()=>{
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',stop);
      window.removeEventListener('pointercancel',stop);
    };
  },[dragging,width,maxY]);

  if(!allowed)return <div className="module-page"><p className="empty">{tr(texts.denied)}</p></div>;

  const selected=template.elements.find(element=>element.id===selectedId);
  const patchSelected=(patch:Partial<TemplateElement>)=>{if(selected)patchElement(selected.id,patch);};
  const patchTheme=(patch:Partial<BillTheme>)=>change(value=>({...value,theme:{...value.theme,...patch}}));
  const nameOf=(element:TemplateElement)=>tr(element.type==='text'&&element.text?.trim().slice(0,28)||labels[element.type]);
  function add(element:TemplateElement){
    changeElements(elements=>[...elements,element]);
    setSelectedId(element.id);
  }
  function remove(id:string){
    changeElements(elements=>elements.filter(element=>element.id!==id));
    if(id===selectedId)setSelectedId(undefined);
  }
  function startDrag(event:ReactPointerEvent<HTMLDivElement>,{id}:TemplateElement){
    if(event.button!==0)return;
    setSelectedId(id);
    const rect=canvas.current?.getBoundingClientRect(),element=template.elements.find(row=>row.id===id);
    if(!rect||!element)return;
    drag.current={element,startX:event.clientX,startY:event.clientY,mmPerPx:width/rect.width};
    setDragging(true);
  }
  async function save(){
    if(!online)return;
    setNotice('');setSaving(true);
    try{
      await setDoc(storeDoc(db,bid,collection,docId),{...serialize(template),updatedAt:serverTimestamp(),updatedBy:session.user.uid});
      setDirty(false);
      setNotice(tr(texts.saved));
    }catch(error){
      setNotice(error instanceof Error?error.message:tr(texts.failed));
    }finally{setSaving(false);}
  }
  const height=selected&&heights[selected.type];
  return <div className={'module-page bill-studio '+className}>
    <button type="button" className="flat bill-studio-back" onClick={()=>{location.hash='#/more';}}><Icon name="back"/> {tr('Back')}</button>
    <div className="module-heading">
      <div><h1>{tr(texts.title)}</h1><p className="quiet">{tr(texts.intro)}</p></div>
      {tabs}
    </div>
    {notice&&<p role="status" className={notice===tr(texts.saved)?'ok':'error'}>{notice}</p>}
    <div className="bill-studio-grid">
      <aside className="panel module-card bill-studio-side">
        <h2>{tr('Elements')}</h2>
        <p className="quiet">{tr(texts.drag)}</p>
        <div className="bill-element-list">
          {template.elements.map(element=><div key={element.id} className={'bill-element-row'+(element.id===selectedId?' selected':'')}>
            <button type="button" className="flat" onClick={()=>setSelectedId(element.id)}>
              <span>{nameOf(element)}</span><small>{element.visible===false?tr('Hidden'):`${element.x} · ${element.y} mm`}</small>
            </button>
            <button type="button" className="flat danger" aria-label={tr('Delete')+' '+nameOf(element)} onClick={()=>remove(element.id)}>×</button>
          </div>)}
        </div>
        <h3>{tr('Add element')}</h3>
        <div className="bill-add-grid">
          {Object.keys(labels).map(type=><button key={type} type="button" onClick={()=>add(newElement(type,template))}><span aria-hidden="true">+</span> {tr(labels[type])}</button>)}
        </div>
      </aside>
      <section className="bill-studio-stage">
        <div className="bill-studio-toolbar">
          <label>{tr('Template name')}<input value={template.name} maxLength={60} onChange={event=>{const name=event.target.value;change(value=>({...value,name}));}}/></label>
          {toolbar?.(template,change)}
          <div className="row wrap">
            <button type="button" onClick={()=>{change(reset);setSelectedId(undefined);}}>{tr('Reset to default')}</button>
            <button type="button" className="primary" disabled={!online||saving} onClick={()=>void save()}>{saving?tr('Saving…'):tr(texts.save)}</button>
          </div>
        </div>
        {dirty&&<p className="quiet">{tr('Unsaved changes')}</p>}
        <div className="bill-studio-scroll">
          <div className="bill-studio-canvas" ref={canvas}>{preview(template,{editing:true,selectedId,onSelect:setSelectedId,onPointerDown:startDrag})}</div>
        </div>
        <p className="quiet">{tr(texts.note)}</p>
      </section>
      <aside className="panel module-card bill-studio-side">
        <h2>{tr('Design settings')}</h2>
        {selected?<div className="bill-inspector" key={selected.id}>
          <label>{tr('Element type')}<select value={selected.type} onChange={event=>{
            const type=event.target.value;
            patchSelected({type,...(type==='text'&&!selected.text?{text:'Custom text'}:{})});
          }}>{Object.keys(labels).map(type=><option key={type} value={type}>{tr(labels[type])}</option>)}</select></label>
          {selected.type==='text'&&<label>{tr('Text')}<textarea rows={3} maxLength={280} value={selected.text??''} onChange={event=>patchSelected({text:event.target.value})}/></label>}
          {selected.type==='text'&&<p className="quiet">{tr(texts.tokens)}</p>}
          <div className="bill-number-grid">
            <NumberField label={tr('X (mm)')} min={0} max={width-4} value={selected.x} onChange={x=>patchSelected({x,w:Math.min(selected.w,width-x)})}/>
            <NumberField label={tr('Y (mm)')} min={0} max={maxY} value={selected.y} onChange={y=>patchSelected({y})}/>
            <NumberField label={tr('Width (mm)')} min={4} max={width-selected.x} value={selected.w} onChange={w=>patchSelected({w})}/>
            <NumberField label={tr('Font size (pt)')} min={4} max={48} value={selected.fontSize??defaults.fontSize} onChange={fontSize=>patchSelected({fontSize})}/>
          </div>
          {height&&<div className="bill-number-grid">
            <NumberField label={tr(height.label)} min={2} max={maxY} value={selected.h??height.value} onChange={h=>patchSelected({h})}/>
          </div>}
          <div className="bill-number-grid">
            <label>{tr('Alignment')}<select value={selected.align??defaults.align} onChange={event=>patchSelected({align:event.target.value as BillAlign})}>
              <option value="left">{tr('Left')}</option><option value="center">{tr('Center')}</option><option value="right">{tr('Right')}</option>
            </select></label>
            <label>{tr('Element color')}<input type="color" value={selected.color??defaults.color?.(selected,template.theme)??template.theme.text} onChange={event=>patchSelected({color:event.target.value})}/></label>
          </div>
          <div className="row wrap bill-check-row">
            <label className="row"><input type="checkbox" checked={selected.bold===true} onChange={event=>patchSelected({bold:event.target.checked})}/> {tr('Bold')}</label>
            <label className="row"><input type="checkbox" checked={selected.visible!==false} onChange={event=>patchSelected({visible:event.target.checked})}/> {tr('Visible')}</label>
          </div>
          {selected.color&&<button type="button" className="flat" onClick={()=>patchSelected({color:undefined})}>{tr('Use theme text color')}</button>}
          <div className="row wrap">
            <button type="button" onClick={()=>{
              const x=Math.min(width-4,selected.x+2);
              add({...selected,id:crypto.randomUUID().slice(0,8),x,w:Math.min(selected.w,width-x),y:Math.min(maxY,selected.y+3)});
            }}>{tr('Duplicate')}</button>
            <button type="button" className="danger" onClick={()=>remove(selected.id)}>{tr('Delete element')}</button>
          </div>
        </div>:<p className="quiet">{tr('Select an element to change its text, position, size and style.')}</p>}
        <h3>{tr('Theme')}</h3>
        <div className="bill-theme-presets">
          {Object.entries(presets).map(([key,{label,theme}])=><button key={key} type="button"
            aria-pressed={template.theme.accent===theme.accent&&template.theme.font===theme.font&&template.theme.border===theme.border&&template.theme.background===theme.background}
            onClick={()=>patchTheme(theme)}>{tr(label)}</button>)}
        </div>
        <div className="bill-number-grid">
          <label>{tr('Accent color')}<input type="color" value={template.theme.accent} onChange={event=>patchTheme({accent:event.target.value})}/></label>
          <label>{tr('Text color')}<input type="color" value={template.theme.text} onChange={event=>patchTheme({text:event.target.value})}/></label>
          <label>{tr('Background')}<input type="color" value={template.theme.background} onChange={event=>patchTheme({background:event.target.value})}/></label>
          <label>{tr('Font')}<select value={template.theme.font} onChange={event=>patchTheme({font:event.target.value as BillTheme['font']})}>
            <option value="sans">{tr('Sans serif')}</option><option value="serif">{tr('Serif')}</option><option value="mono">{tr('Monospace')}</option>
          </select></label>
        </div>
        <label className="row"><input type="checkbox" checked={template.theme.border} onChange={event=>patchTheme({border:event.target.checked})}/> {tr('Outer border')}</label>
      </aside>
    </div>
  </div>;
}
