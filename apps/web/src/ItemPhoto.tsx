import {useState} from 'react';
import {ItemImage} from '../../../packages/contracts/ItemImage';
import {uploadItemImage} from '../../../packages/contracts/cloudinary';
import {tr} from '../../../packages/contracts/language';
import {explain,type Session} from '../../../packages/contracts/ui';

// The picture is its own upload button.
export function ItemPhoto({src,alt,session,disabled=false,onChange,onBusy,upload}:{
  src:string;alt:string;session:Session;disabled?:boolean;onChange:(url:string)=>void|Promise<void>;onBusy?:(busy:boolean)=>void;upload?:(file:File)=>Promise<string>;
}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function change(next:()=>Promise<string>){
    setBusy(true);onBusy?.(true);setError('');
    try{await onChange(await next());}
    catch(problem){setError(explain(problem));}
    finally{setBusy(false);onBusy?.(false);}
  }
  const off=disabled||busy,action=tr(src?'Change image':'Add image');
  return <div className="item-photo">
    <label title={action} aria-disabled={off}>
      <ItemImage src={src} alt={alt}/>
      <span className="item-photo-action">{busy?tr('Uploading image…'):action}</span>
      <input type="file" aria-label={action} accept="image/png,image/jpeg,image/webp" disabled={off} onChange={event=>{
        const file=event.target.files?.[0];event.target.value='';
        if(file)void change(async()=>upload?upload(file):uploadItemImage(file,await session.user.getIdToken(),session.bid));
      }}/>
    </label>
    {src&&!busy&&<button type="button" title={tr('Remove image')} aria-label={tr('Remove image')} disabled={off} onClick={()=>void change(async()=>'')}>×</button>}
    {error&&<small role="alert">{tr(error)}</small>}
  </div>;
}
