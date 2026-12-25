import {useRef,useState} from 'react';
import {csvImportId,readTemplate} from '../../../packages/contracts/csv';
import {tr} from '../../../packages/contracts/language';
import {explain,Icon} from '../../../packages/contracts/ui';

type CsvEntry={name:string;reference?:string;barcode?:string};
type Checked<T>={line:number;values:T};
type TemplateBridge={saveCsv?:(name:string,contents:string)=>void};

export function CsvImport<T extends CsvEntry>({headers,oldHeaders,filename,store,online,parse,save,known,names,help}:{
  headers:readonly string[];oldHeaders?:readonly string[];filename:string;store:string;online:boolean;help:string;
  parse:(cells:string[])=>T;save:(entry:T,id:string)=>Promise<boolean>;known?:(entry:T)=>boolean;names?:Set<string>;
}){
  const [rows,setRows]=useState<Checked<T>[]>([]);
  const [errors,setErrors]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [checked,setChecked]=useState(false);
  const [done,setDone]=useState(0);
  const [message,setMessage]=useState('');
  const pendingRead=useRef(0);

  function download(){
    const separator=(1.1).toLocaleString().includes(',')?';':',';
    const contents='\uFEFF'+headers.join(separator)+'\r\n';
    const bridge=(window as Window&{OrdoPhone?:TemplateBridge}).OrdoPhone;
    if(bridge?.saveCsv){bridge.saveCsv(filename,contents);return;}
    const url=URL.createObjectURL(new Blob([contents],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function load(file:File){
    const version=++pendingRead.current;
    setChecked(false);setRows([]);setDone(0);setErrors([]);setMessage('');
    try{
      const bytes=await file.arrayBuffer();
      let content;
      try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch{throw Error('Save the file as CSV UTF-8 in Excel and load it again.');}
      const stock=!!oldHeaders,old=stock&&content.split(/\r?\n/,1)[0].split(/[;,]/).at(-1)?.trim()===oldHeaders.at(-1);
      const data=readTemplate(content,old?oldHeaders:headers);
      if(version!==pendingRead.current)return;
      const next:Checked<T>[]=[],problems:string[]=[];
      const seen=new Map<string,number>();
      for(const row of data){
        try{
          if(row.cells.length!==headers.length)throw Error('Use the same number of columns as the template.');
          const nullIndex=row.cells.findIndex(cell=>/^null$/i.test(cell));
          if(!stock&&nullIndex>=0)throw Error(headers[nullIndex]+': replace NULL with a value or leave an optional field blank.');
          if(row.cells.every(v=>!v||/^null$/i.test(v)))continue;
          const values=parse(old?[row.cells.at(-1)!,...row.cells.slice(0,-1)]:row.cells);
          for(const field of ['reference','barcode'] as const){
            const code=values[field]&&field+':'+values[field].toLowerCase();
            if(code){if(seen.has(code))throw Error('Duplicate '+field+' · '+seen.get(code));seen.set(code,row.line);}
          }
          const serialized=JSON.stringify(values),previous=seen.get(serialized);
          if(previous!==undefined)throw Error('Duplicates line '+previous+'.');
          seen.set(serialized,row.line);
          next.push({line:row.line,values});
        }catch(error){problems.push(tr("Line")+' '+row.line+' · '+tr(explain(error)));}
      }
      if(!next.length&&!problems.length)problems.push(tr("Add at least one item below the header and load the file again."));
      setRows(next);setErrors(problems);setChecked(true);
    }catch(error){if(version===pendingRead.current)setErrors([tr(explain(error))]);}
  }
  async function importRows(){
    if(busy||!online||errors.length||!rows.length)return;
    setBusy(true);setDone(0);setMessage('');
    let added=0,processed=0;
    try{
      for(const row of rows){
        try{
          if(!known?.(row.values)&&await save(row.values,await csvImportId(store,row.values)))added++;
          setDone(++processed);
        }catch(error){
          setMessage(tr("Import stopped at line")+' '+row.line+' · '+tr(explain(error))+' '+tr("Reload the same CSV to retry. Previously imported rows will be skipped."));
          return;
        }
      }
      setMessage(tr("Rows added")+ ' '+added+' · '+tr(known?"Already in stock, skipped":"Already imported")+' '+(processed-added));
      setRows([]);setChecked(false);
    }finally{setBusy(false);}
  }
  const sameName=(row:Checked<T>)=>{const name=row.values.name.toLowerCase();return !!names&&!!name&&(names.has(name)||rows.some(other=>other!==row&&other.values.name.toLowerCase()===name));};
  const fresh=rows.filter(row=>!known?.(row.values)).length;
  return <section className="panel module-card stack csv-panel">
    <h2>{tr("Batch import")}</h2>
    <p className="quiet">{tr("Fill in the template in Excel, keep the header unchanged, and save it as CSV UTF-8.")}</p>
    <p className="quiet">{tr(help)}</p>
    <div className="row wrap">
      <button type="button" onClick={download}>{tr("Download template")}</button>
      <label className="csv-file">{tr("Load CSV")}<input type="file" accept=".csv,text/csv" disabled={busy} onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value='';
        if(file)void load(file);
      }}/></label>
    </div>
    {errors.length>0&&<div className="error" role="alert"><strong>{tr("Fix the rows below in Excel and load the CSV again. No rows were imported.")}</strong>
      <ul>{errors.map((error,index)=><li key={index}>{error}</li>)}</ul>
    </div>}
    {checked&&!errors.length&&<div className="stack">
      <p role="status">{fresh} {tr("rows ready to import")}</p>
      <ul className="csv-preview">{rows.map(row=><li key={row.line}>{row.values.reference??row.line} · {row.values.name||tr('Missing name')}{known?.(row.values)?' · '+tr('Already in stock, skipped'):sameName(row)&&<strong className="warn"> · {tr('Same name as another item')}</strong>}</li>)}</ul>
      <button className="primary" type="button" disabled={busy||!online||!fresh} onClick={()=>void importRows()}><Icon name="plus"/> {tr("Import rows")}</button>
    </div>}
    {busy&&<p role="status">{tr("Rows processed")} {done}/{rows.length}</p>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
