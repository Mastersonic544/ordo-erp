import {useState,type ReactNode} from 'react';
import {doc,writeBatch} from 'firebase/firestore';
import {ItemPhoto} from './ItemPhoto';
import {sellsOnCredit} from '../../../packages/contracts/model';
import {tr} from '../../../packages/contracts/language';
import {db,Icon,useTask,type Session} from '../../../packages/contracts/ui';
import {activity} from '../../../packages/contracts/activity';

const alertFields={alertStock:'Low-stock alerts',alertActivity:'Important activity',alertOverdue:'Overdue customer balances',alertDigest:'Morning summary'} as const;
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

export function BusinessSettings({session,online,notifications,printing}:{session:Session;online:boolean;notifications?:ReactNode;printing?:ReactNode}){
  const {business,bid}=session;
  const [name,setName]=useState(business.name);
  const [logo,setLogo]=useState(business.receiptLogo??'');
  const [width,setWidth]=useState(business.receiptWidth??'a4');
  const [advanced,setAdvanced]=useState(business.advanced??false);
  const [manufacturing,setManufacturing]=useState(business.manufacturing??false);
  const [alerts,setAlerts]=useState(()=>({
    alertStock:business.alertStock??true,alertActivity:business.alertActivity??true,
    alertOverdue:business.alertOverdue??true,alertDigest:business.alertDigest??false
  }));
  const [credit,setCredit]=useState(sellsOnCredit(business));
  const [saved,setSaved]=useState(false);
  const task=useTask();
  const save=<div className="module-actions"><button className="primary" disabled={!online||task.busy}>{tr("Save settings")}</button>
    {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}{saved&&<p className="ok" role="status">{tr("Business settings saved.")}</p>}</div>;
  return <div className="settings-content"><form onSubmit={event=>{
    event.preventDefault();
    setSaved(false);
    void task.run(async()=>{
      if(!name.trim())throw Error('Enter the business name.');
      const batch=writeBatch(db);
      batch.update(doc(db,'businesses',bid),{name:name.trim(),receiptLogo:logo,receiptWidth:width,advanced,manufacturing,credit,...alerts});
      batch.set(doc(db,'businesses',bid,'notificationSettings','current'),{...alerts,advanced,timezone:business.timezone});
      batch.set(...activity(db,bid,session.user.uid,'Business settings updated',name.trim()));
      await batch.commit();
      setSaved(true);
    });
  }}>
    <section className="panel module-card module-form"><div className="module-card-heading"><Icon name="stores"/><h2>{tr("Business and receipts")}</h2></div>
    <div className="item-identity">
    <ItemPhoto src={logo} alt={tr("Receipt logo")} session={session} disabled={task.busy} upload={receiptImage} onChange={setLogo}/>
    <label>{tr("Business name")}<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>{tr("Default bill format")}<select value={width} onChange={event=>setWidth(event.target.value as typeof width)}>
      <option value="58">{tr("Small")} · 58 mm</option><option value="80">{tr("Medium")} · 80 mm</option><option value="a4">{tr("Large")} · A4</option>
    </select></label></div>
    {save}{printing&&<div className="settings-group"><h3>{tr("Receipt printing on this device")}</h3>{printing}</div>}</section>
    <section className="panel module-card"><div className="module-card-heading"><Icon name="more"/><h2>{tr("Advanced and notifications")}</h2></div>
    <div className="module-switches">
    <div className="row between"><label htmlFor="advanced-mode">{tr("Advanced mode")}</label>
      <button type="button" className="switch-pill" id="advanced-mode" role="switch" aria-checked={advanced} onClick={()=>setAdvanced(!advanced)}>
        {tr(advanced?"On":"Off")}
      </button></div>
    <div className="row between"><label htmlFor="credit-mode">{tr("Customers can owe money")}<small>{tr("Off hides balances and refuses unpaid sales. Existing debts stay saved.")}</small></label>
      <button type="button" className="switch-pill" id="credit-mode" role="switch" aria-checked={credit} onClick={()=>setCredit(!credit)}>{tr(credit?"On":"Off")}</button></div>
    {advanced&&<div className="row between"><label htmlFor="manufacturing-mode">{tr("Manufacturing")}</label>
      <button type="button" className="switch-pill" id="manufacturing-mode" role="switch" aria-checked={manufacturing}
        onClick={()=>setManufacturing(!manufacturing)}>{tr(manufacturing?"On":"Off")}</button></div>}
    {(Object.keys(alertFields) as (keyof typeof alertFields)[]).map(key=><div className="row between" key={key}>
      <label htmlFor={key}>{tr(alertFields[key])}</label><button id={key} type="button" className="switch-pill" role="switch"
        aria-checked={alerts[key]} onClick={()=>setAlerts({...alerts,[key]:!alerts[key]})}>{tr(alerts[key]?"On":"Off")}</button>
    </div>)}</div>
    {save}{notifications&&<div className="settings-group"><h3>{tr("Notifications on this device")}</h3><div className="module-actions">{notifications}</div></div>}</section>
  </form></div>;
}
