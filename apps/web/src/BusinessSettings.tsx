import {useState} from 'react';
import {doc,writeBatch} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {db,useTask,type Session} from '../../../packages/contracts/ui';
import {activity} from '../../../packages/contracts/activity';

async function receiptImage(file:File) {
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10_000_000)throw Error('Choose a PNG, JPEG or WebP under 10 MB.');
  const image=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,380/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const context=canvas.getContext('2d');
    if(!context)throw Error('The receipt image could not be read.');
    context.fillStyle='white';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const logo=canvas.toDataURL('image/jpeg',0.78);
    if(logo.length>140000)throw Error('Choose a smaller receipt image.');
    return logo;
  }finally{image.close();}
}

export function BusinessSettings({session,online}:{session:Session;online:boolean}){
  const {business,bid}=session;
  const [name,setName]=useState(business.name);
  const [logo,setLogo]=useState(business.receiptLogo??'');
  const [width,setWidth]=useState(business.receiptWidth??'a4');
  const [advanced,setAdvanced]=useState(business.advanced??false);
  const [saved,setSaved]=useState(false);
  const task=useTask();
  return <form className="panel stack dashboard-card" onSubmit={event=>{
    event.preventDefault();
    setSaved(false);
    void task.run(async()=>{
      if(!name.trim())throw Error('Enter the business name.');
      const batch=writeBatch(db);
      batch.update(doc(db,'businesses',bid),{name:name.trim(),receiptLogo:logo,receiptWidth:width,advanced});
      batch.set(...activity(db,bid,session.user.uid,'Business settings updated',name.trim()));
      await batch.commit();
      setSaved(true);
    });
  }}>
    <h2>{tr("Business and receipts")}</h2>
    <label>{tr("Business name")}<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
    {logo&&<div className="row wrap"><img className="receipt-logo" src={logo} alt={tr("Receipt logo")}/>
      <button type="button" onClick={()=>setLogo('')}>{tr("Remove picture")}</button></div>}
    <label>{tr("Receipt picture")}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={task.busy} onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';
      if(file)void task.run(async()=>setLogo(await receiptImage(file)));
    }}/></label>
    <label>{tr("Receipt paper")}<select value={width} onChange={event=>setWidth(event.target.value as typeof width)}>
      <option value="a4">{tr("Standard paper")}</option><option value="58">58 mm</option><option value="80">80 mm</option>
    </select></label>
    <div className="row between"><label htmlFor="advanced-mode">{tr("Advanced mode")}</label>
      <button type="button" className="switch-pill" id="advanced-mode" role="switch" aria-checked={advanced} onClick={()=>setAdvanced(!advanced)}>
        {tr(advanced?"On":"Off")}
      </button></div>
    {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
    {saved&&<p className="ok" role="status">{tr("Business settings saved.")}</p>}
    <button className="primary" disabled={!online||task.busy}>{tr("Save settings")}</button>
  </form>;
}
