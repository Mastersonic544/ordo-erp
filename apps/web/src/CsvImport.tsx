import {useRef,useState} from 'react';
import {csvImportId,readTemplate} from '../../../packages/contracts/csv';
import {tr} from '../../../packages/contracts/language';
import {explain,Icon} from '../../../packages/contracts/ui';

type CsvEntry={name:string};
type Checked<T>={line:number;values:T};
type TemplateBridge={saveCsv?:(name:string,contents:string)=>void};

export function CsvImport<T extends CsvEntry>({headers,filename,store,online,parse,save,help}:{
  headers:readonly string[];filename:string;store:string;online:boolean;help:string;
  parse:(cells:string[])=>T;save:(entry:T,id:string)=>Promise<boolean>;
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
      // Stock files saved from older templates end at an earlier column.
      const stock=headers.at(-1)==='reference',lastColumn=content.split(/\r?\n/,1)[0].split(/[;,]/).at(-1)?.trim();
      const columns=stock&&['low_stock_threshold','barcode'].includes(lastColumn??'')?headers.slice(0,headers.indexOf(lastColumn!)+1):headers;
      const data=readTemplate(content,columns);
      if(version!==pendingRead.current)return;
      const next:Checked<T>[]=[],problems:string[]=[];
      const seen=new Map<string,number>();
      for(const row of data){
        try{
          if(row.cells.length!==columns.length)throw Error('Use the same number of columns as the template.');
          const nullIndex=row.cells.findIndex(cell=>/^null$/i.test(cell));
          if(!stock&&nullIndex>=0)throw Error(headers[nullIndex]+': replace NULL with a value or leave an optional field blank.');
          if(row.cells.every(v=>!v||/^null$/i.test(v)))continue;
          const values=parse(row.cells);
          const code=(values as CsvEntry&{barcode?:string}).barcode?.toLowerCase();
          if(code){if(seen.has(code))throw Error('Duplicate barcode · '+seen.get(code));seen.set(code,row.line);}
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
          if(await save(row.values,await csvImportId(store,row.values)))added++;
          setDone(++processed);
        }catch(error){
          setMessage(tr("Import stopped at line")+' '+row.line+' · '+tr(explain(error))+' '+tr("Reload the same CSV to retry. Previously imported rows will be skipped."));
          return;
        }
      }
      setMessage(tr("Rows added")+ ' '+added+' · '+tr("Already imported")+' '+(processed-added));
      setRows([]);setChecked(false);
    }finally{setBusy(false);}
  }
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
      <p role="status">{rows.length} {tr("rows ready to import")}</p>
      <ul className="csv-preview">{rows.map(row=><li key={row.line}>{row.line} · {row.values.name||tr('Missing name')}</li>)}</ul>
      <button className="primary" type="button" disabled={busy||!online} onClick={()=>void importRows()}><Icon name="plus"/> {tr("Import rows")}</button>
    </div>}
    {busy&&<p role="status">{tr("Rows processed")} {done}/{rows.length}</p>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
