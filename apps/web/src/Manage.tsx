import {BarcodeField} from '../../../packages/contracts/Barcode';
import {ItemPhoto} from './ItemPhoto';
import { tr } from '../../../packages/contracts/language';
import { isTauri } from '@tauri-apps/api/core';
import { useEffect,useMemo,useState,type FormEvent } from 'react';
import { deleteApp,initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword,deleteUser,inMemoryPersistence,sendPasswordResetEmail,setPersistence,signInWithEmailAndPassword } from 'firebase/auth';
import { collection,getDocFromServer,getDocs,onSnapshot,runTransaction,serverTimestamp,writeBatch } from 'firebase/firestore';
import { makeAuth,parseMoney,productReference,referenceKey,storeDoc,tokens,usingEmulators,workerTasks,workerPresets,type Product,type Membership,type WorkerTask,type WorkerJob } from '../../../packages/contracts/model';
import { auth,db,Icon,useTask,type Session } from '../../../packages/contracts/ui';
import { parseVatRate,tunisiaVatRates } from '../../../packages/contracts/vat';
import {activity,importantEvent} from '../../../packages/contracts/activity';
import {SupplierInput} from './Suppliers';
import {WorkerStats} from './WorkerStats';
import {addStockEntry,nextCode,stockEntry} from '../../../packages/contracts/inventory';

type Store = {id:string;name:string};
type Cashier = Membership&{id:string;email?:string;name?:string};
const taskLabels:Record<WorkerTask,string>={sales:'Sales and receipts',customers:'Customers',quotes:'Quotes',manufacturing:'Manufacturing',delivery:'Delivery'};
const jobs:Record<WorkerJob,string>={cashier:'Cashier',manager:'Manager',manufacturer:'Manufacturer',delivery:'Delivery worker'};

function WorkerPermissions({member}:{member?:Membership}){
  const [job,setJob]=useState<WorkerJob>(member?.job??'cashier');
  const [tasks,setTasks]=useState<WorkerTask[]>(member?.tasks??workerPresets[job]);
  return <>
    <label>{tr("Worker role")}<select name="job" value={job} onChange={event=>{
      const next=event.target.value as WorkerJob;
      setJob(next);setTasks(workerPresets[next]);
    }}>{Object.entries(jobs).map(([key,label])=><option key={key} value={key}>{tr(label)}</option>)}</select></label>
    <fieldset className="stack worker-tasks"><legend>{tr("Module access")}</legend>{workerTasks.map(task=><label className="row" key={task}>
      <input type="checkbox" name="tasks" value={task} checked={tasks.includes(task)} onChange={event=>setTasks(event.target.checked?[...tasks,task]:tasks.filter(item=>item!==task))}/>
      {tr(taskLabels[task])}</label>)}</fieldset>
  </>;
}

export function Manage({session,stores,products,mode,item,initialStore='main',online,staffId,onStore,onStaff}:{session:Session;stores:Store[];products:Product[];mode:'item'|'manage'|'staff';item?:Product;initialStore?:string;online:boolean;staffId?:string;onStore?:(id:string)=>void;onStaff?:(id:string)=>void}){
  const task=useTask();
  const [notice,setNotice]=useState('');
  const configuredVat=item?.vatRateBps;
  const [vatChoice,setVatChoice]=useState(()=>configuredVat===undefined?'':configuredVat===0?'0':
    tunisiaVatRates.some(rate=>rate*100===configuredVat)?String(configuredVat/100):'custom');
  const {bid,business}=session;
  const [nameInput,setNameInput]=useState(item?.name??'');
  const [typedReference,setReferenceInput]=useState<string>();
  // An older item without a reference keeps the barcode it was shown under.
  const suggested=useMemo(()=>mode==='item'&&online?{reference:nextCode(products,'reference'),barcode:nextCode(products,'barcode')}:{reference:'',barcode:''},[mode,online,products]);
  const referenceInput=typedReference??(item?.reference||item?.barcode||suggested.reference);
  const [priceInput,setPriceInput]=useState(item?.price?(item.price/10**business.exponent).toFixed(business.exponent):'');
  const [image,setImage]=useState(item?.image??'');
  const [uploading,setUploading]=useState(false);
  const [added,setAdded]=useState(0);
  const [supplier,setSupplier]=useState(item?undefined:'');
  useEffect(()=>{
    if(!item)return;
    return onSnapshot(storeDoc(db,bid,'productPrivate',item.id),snapshot=>{
      setSupplier(snapshot.data()?.supplier??'');
    });
  },[bid,item?.id]);
  const [staff,setStaff]=useState<Cashier[]>();
  const [managementForm,setManagementForm]=useState<'store'|'worker'>();
  const selected=staff?.find(cashier=>cashier.id===staffId);
  useEffect(()=>{
    if(mode!=='staff')return;
    return onSnapshot(collection(db,'businesses',bid,'members'),snapshot=>
      setStaff(snapshot.docs.map(d=>({id:d.id,...d.data()} as Cashier)).filter(m=>m.role==='cashier')));
  },[bid,mode]);
  const locations=[{id:'main',name:business.storeName},...stores];
  function submit(e:FormEvent<HTMLFormElement>,action:(fields:FormData)=>Promise<string>){
    e.preventDefault();
    const form=e.currentTarget;
    const data=new FormData(form);
    void task.run(async()=>{
      setNotice('');
      setNotice(await action(data));
      if(!item&&!staffId){form.reset();setVatChoice('');if(mode==='item'){setNameInput('');setReferenceInput(undefined);setPriceInput('');setImage('');setAdded(count=>count+1);}}
    });
  }
  const value=(data:FormData,name:string)=>String(data.get(name)??'').trim();
  const locationField=(initial=initialStore)=> <label>{tr("Store")}<select name="store" defaultValue={initial}>{locations.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>;
  // A new name typed on an item also joins the supplier directory.
  async function rememberSupplier(name:string){
    if(!name||session.member.role!=='owner')return;
    const known=await getDocs(collection(db,'businesses',bid,'suppliers'));
    if(known.docs.some(row=>String(row.data().name).toLowerCase()===name.toLowerCase()))return;
    const batch=writeBatch(db);
    batch.set(storeDoc(db,bid,'suppliers',crypto.randomUUID()),{name,email:'',phone:'',address:'',notes:'',active:true,updatedAt:serverTimestamp()});
    batch.set(...activity(db,bid,session.user.uid,'Supplier added',name));
    await batch.commit();
  }
  async function addItem(data:FormData) {
    const field=(name:string)=>value(data,name);
    const supply=field('supplier');
    const rate=field('vatChoice');
    const reference=field('reference');
    if(!reference||reference.length>120)throw Error('Enter a reference of up to 120 characters.');
    const key=referenceKey(reference),ownKey=referenceKey(item?.reference??'');
    if(key!==ownKey&&products.some(p=>p.id!==item?.id&&referenceKey(productReference(p))===key))throw Error('This reference already belongs to another item.');
    if(!rate&&!item)throw Error('Choose a TVA rate.');
    if(item){
      const vat=rate?{vatRateBps:parseVatRate(rate==='custom'?field('customVat'):rate)}:{};
      const ref=storeDoc(db,bid,'products',item.id);
      const price=parseMoney(field('price'),business.exponent),name=field('name'),barcode=field('barcode');
      if(!name||price<1||price>100_000_000)throw Error('Enter an item name and a valid selling price.');
      if(barcode&&!/^[A-Za-z0-9_-]{1,80}$/.test(barcode))throw Error('Use 1 to 80 letters, digits, hyphens or underscores for the barcode.');
      await runTransaction(db,async t=>{
        const latest=(await t.get(ref)).data();
        if(latest?.version!==item.version)throw Error('The item changed. Reopen it and try again.');
        const previous=String(latest?.barcode??'');
        const changed=barcode.toLowerCase()!==previous.toLowerCase();
        const codeRef=changed&&barcode?storeDoc(db,bid,'barcodes',barcode.toLowerCase()):undefined;
        const oldRef=changed&&previous?storeDoc(db,bid,'barcodes',previous.toLowerCase()):undefined;
        const existing=codeRef?await t.get(codeRef):undefined;
        const old=oldRef?await t.get(oldRef):undefined;
        const owned=storeDoc(db,bid,'references',key),owner=await t.get(owned);
        const oldOwned=ownKey&&ownKey!==key?storeDoc(db,bid,'references',ownKey):undefined,oldOwner=oldOwned?await t.get(oldOwned):undefined;
        if(key!==ownKey&&owner.exists())throw Error('This reference already belongs to another item.');
        if(existing?.exists()&&existing.data()?.product!==item.id)throw Error('This barcode already belongs to another item.');
        const active=data.get('active')==='on';
        // Items saved before references were unique claim theirs on the next edit.
        if(!owner.exists())t.set(owned,{product:item.id});
        if(oldOwned&&oldOwner?.data()?.product===item.id)t.delete(oldOwned);
        if(codeRef)t.set(codeRef,{product:item.id});
        if(oldRef&&old?.exists()&&old.data()?.product===item.id)t.delete(oldRef);
        t.update(ref,{name,reference,barcode,category:field('category'),price,...vat,active,image,version:item.version+1});
        t.set(storeDoc(db,bid,'productPrivate',item.id),{supplier:supply});
        const event=activity(db,bid,session.user.uid,active===item.active?'Item edited':active?'Item restored':'Item archived',name);
        t.set(...event);
        if(item.active&&!active)t.set(...importantEvent(db,bid,session.user.uid,'activity',event[0].id));
      });
      await rememberSupplier(supply);
      return 'Item updated.';
    }
    const entry=stockEntry([reference,field('name'),field('category'),supply,field('price'),field('unitCost'),
      rate==='custom'?field('customVat'):rate,field('quantity'),field('threshold'),field('barcode')],business.exponent);
    await addStockEntry(db,bid,session.user.uid,field('store'),{...entry,image});
    await rememberSupplier(supply);
    return 'Item added.';
  }
  async function addCashier(data:FormData){
    const staffApp=initializeApp(tokens,'staff-'+crypto.randomUUID());
    try{
      const staffAuth=makeAuth(staffApp);
      await setPersistence(staffAuth,inMemoryPersistence);
      const email=value(data,'email').toLowerCase(),password=String(data.get('password')??'');
      let created=false;
      let account;
      try{
        account=await createUserWithEmailAndPassword(staffAuth,email,password);
        created=true;
      }catch(e){
        if(!(e instanceof Error)||!('code' in e)||e.code!=='auth/email-already-in-use')throw e;
        account=await signInWithEmailAndPassword(staffAuth,email,password);
      }
      const target=storeDoc(db,bid,'members',account.user.uid);
      try{
        await runTransaction(db,async t=>{
          if((await t.get(target)).exists())throw Error('This account already belongs to this business.');
          t.set(target,{email,name:value(data,'name'),active:true,role:'cashier',job:value(data,'job'),register:value(data,'register'),store:value(data,'store'),tasks:data.getAll('tasks')});
          t.set(...activity(db,bid,session.user.uid,'Cashier added',value(data,'name')||email,value(data,'store')));
        });
      }catch(e){
        if(created){
          const check=await getDocFromServer(target).catch(()=>undefined);
          if(check&&!check.exists())await deleteUser(account.user).catch(()=>{});
        }
        throw e;
      }
      return 'Cashier access added.';
    }finally{await deleteApp(staffApp);}
  }
  async function saveCashier(data:FormData) {
    if(!selected)throw Error('Cashier unavailable.');
    const ref=storeDoc(db,bid,'members',selected.id);
    const name=value(data,'name');
    if(!name)throw Error('Enter the cashier name.');
    const batch=writeBatch(db);
    batch.update(ref,{name,job:value(data,'job'),store:value(data,'store'),register:value(data,'register'),tasks:data.getAll('tasks')});
    batch.set(...activity(db,bid,session.user.uid,'Cashier details updated',name,value(data,'store')));
    await batch.commit();
    return 'Cashier details updated.';
  }
  async function changeCashierLogin(data:FormData) {
    if(!selected)throw Error('Cashier unavailable.');
    const email=value(data,'email').toLowerCase();
    const password=String(data.get('password')??'');
    if(!email&&!password)throw Error('Enter a new email or password.');
    const result=await fetch(isTauri()?'https://ordo.ordo-workspace-demo.workers.dev/api/cashier-login':'/api/cashier-login',{
      method:'POST',
      headers:{Authorization:'Bearer '+await session.user.getIdToken(),'Content-Type':'application/json'},
      body:JSON.stringify({business:bid,uid:selected.id,...(email?{email}:{}),...(password?{password}:{})}),
    });
    const response=await result.json();
    if(!result.ok)throw Error(response.error??'Cashier sign-in details could not be updated.');
    return 'Cashier sign-in details updated.';
  }
  if(staffId)return <div className="module-page">
    <div className="module-heading"><h1>{selected?.name||selected?.email||tr("Worker access")}</h1></div>
    {task.message&&<p role="alert" className="error">{tr(task.message)}</p>}
    {notice&&<p role="status" className="ok">{tr(notice)}</p>}
    {selected?<div className="management-grid">
      <form key={selected.id} className="panel module-card" onSubmit={e=>submit(e,saveCashier)}>
        <h2>{tr("Worker details")}</h2>
        <label>{tr("Worker name")}<input name="name" maxLength={100} defaultValue={selected.name} required/></label>
        {locationField(selected.store??'main')}
        <label>{tr("Register ID")}<input name="register" maxLength={32} pattern="[A-Za-z0-9_\-]+" defaultValue={selected.register} required/></label>
        <WorkerPermissions member={selected}/>
        <button className="primary" disabled={!online||task.busy}>{tr("Save worker")}</button>
      </form>
      <section className="panel module-card">
        <h2>{tr("Worker access")}</h2>
        <p>{tr(selected.active?"Active":"Disabled")}</p>
        <button disabled={!online||task.busy} onClick={()=>void task.run(async()=>{
          const batch=writeBatch(db);
          batch.update(storeDoc(db,bid,'members',selected.id),{active:!selected.active});
          const event=activity(db,bid,session.user.uid,selected.active?'Cashier access disabled':'Cashier access restored',selected.name||selected.email||selected.id,selected.store??'main');
          batch.set(...event);
          if(selected.active)batch.set(...importantEvent(db,bid,session.user.uid,'activity',event[0].id));
          await batch.commit();
          setNotice(selected.active?'Cashier access disabled.':'Cashier access restored.');
        })}>{tr(selected.active?"Disable access":"Restore access")}</button>
      </section>
      {!usingEmulators&&<form className="panel module-card" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const data=new FormData(form);
        void task.run(async()=>{setNotice('');setNotice(await changeCashierLogin(data));form.reset();});
      }}>
        <h2>{tr("Worker sign-in")}</h2>
        <p className="quiet">{selected.email}</p>
        <label>{tr("New email")}<input type="email" name="email" maxLength={254} autoComplete="off"/></label>
        <label>{tr("New password")}<input type="password" name="password" minLength={8} maxLength={128} autoComplete="new-password"/></label>
        <div className="module-actions">
          <button className="primary" disabled={!online||task.busy}>{tr("Update sign-in")}</button>
          {selected.email&&<button type="button" disabled={!online||task.busy} onClick={()=>void task.run(async()=>{
            await sendPasswordResetEmail(auth,selected.email!);setNotice('Password reset email sent.');
          })}>{tr("Send password reset")}</button>}
        </div>
      </form>}
    </div>:<p role="status">{tr(staff?"Cashier unavailable.":"Loading cashier…")}</p>}
  </div>;
  return <div className="module-page"><div className="module-heading"><h1>{tr(mode==='item'?(item?'Edit item':'Add item'):mode==='staff'?'Workers':'Stores')}</h1></div>
    {task.message&&<p role="alert" className="error">{tr(task.message)}</p>}{notice&&<p role="status" className="ok">{tr(notice)}</p>}
    <div className={mode==='item'?'item-editor':'stack management-directory'}>
    {mode==='item'?<form className="panel module-card module-form item-form" onSubmit={e=>submit(e,addItem)}>
      <fieldset><legend>{tr("Item details")}</legend><div className="item-fields">
        <div className="item-identity">
          <ItemPhoto src={image} alt={nameInput} session={session} disabled={task.busy} onChange={setImage} onBusy={setUploading}/>
          <label>{tr("Reference")}<input name="reference" maxLength={120} value={referenceInput} onFocus={event=>event.target.select()} onChange={event=>setReferenceInput(event.target.value)} required/></label>
          <label>{tr("Item name")}<input name="name" maxLength={120} value={nameInput} onChange={event=>setNameInput(event.target.value)} required/></label>
        </div>
        <label>{tr("Category")}<input name="category" maxLength={80} defaultValue={item?.category}/></label>
        <SupplierInput bid={bid} key={supplier===undefined?'loading':'supplier'} value={supplier} disabled={supplier===undefined}/>
        <BarcodeField key={added} initial={item?.barcode} suggested={item?'':suggested.barcode} bid={bid} business={business} storeName={locations.find(store=>store.id===initialStore)?.name} itemName={nameInput} priceLabel={priceInput.trim()?priceInput.trim()+' '+business.currency:''} reference={referenceInput}/>
      </div></fieldset>
      <fieldset><legend>{tr("Pricing and TVA")}</legend><div className="item-fields">
        <label>{tr("Selling price (TTC)")} ({business.currency})<input name="price" inputMode="decimal" value={priceInput} onChange={event=>setPriceInput(event.target.value)} required/></label>
        <label>{tr("TVA rate")}<select name="vatChoice" value={vatChoice} onChange={e=>setVatChoice(e.target.value)} required={!item}>
          <option value="" disabled>{tr(item?"TVA unconfigured":"Choose a TVA rate.")}</option>
          <option value="0">{tr("No TVA")}</option>
          {tunisiaVatRates.map(rate=><option key={rate} value={rate}>{rate}%</option>)}
          <option value="custom">{tr("Custom")}</option>
        </select></label>
        {vatChoice==='custom'&&<label>{tr("Custom TVA rate (%)")}<input name="customVat" inputMode="decimal" defaultValue={configuredVat===undefined?undefined:String(configuredVat/100)} required/></label>}
      </div>
      <p className="quiet">{tr("Enter the price the customer pays, with any TVA already included.")}</p>
      {!item&&<div className="item-fields">
        <label>{tr("Purchase price per unit")} ({business.currency})<input name="unitCost" inputMode="decimal" required/></label>
        <p className="quiet">{tr("Exclude only the supplier TVA your business can recover.")}</p>
      </div>}</fieldset>
      {item?<label className="row"><input type="checkbox" name="active" defaultChecked={item.active||!item.name||!item.price}/> {tr("Active item (uncheck to archive)")}</label>:<fieldset><legend>{tr("Opening stock")}</legend><div className="item-fields">{locationField()}<label>{tr("Opening quantity")}<input name="quantity" type="number" min="0" max="1000000" step="1" defaultValue="0" required/></label><label>{tr("Low-stock threshold")}<input name="threshold" type="number" min="0" max="1000000" step="1" defaultValue="2" required/></label></div></fieldset>}
      <button className="primary" disabled={!online||task.busy||uploading||supplier===undefined}>{item?tr("Save item"):tr("Add item")}</button>
    </form>:<>
      {mode==='manage'&&<section className="panel module-card"><div className="row between wrap"><div className="module-card-heading"><Icon name="stores"/><h2>{tr("Store directory")}</h2></div>
        <button className="module-inline" type="button" aria-expanded={managementForm==='store'} onClick={()=>setManagementForm(managementForm==='store'?undefined:'store')}><Icon name="plus"/>{tr("Add store")}</button></div>
      {managementForm==='store'&&<form className="module-detail stack" onSubmit={e=>submit(e,async data=>{
        const name=value(data,'name');
        if(!name)throw Error('Enter the store name.');
        const batch=writeBatch(db);
        const store=crypto.randomUUID();
        batch.set(storeDoc(db,bid,'stores',store),{name});
        batch.set(...activity(db,bid,session.user.uid,'Store added',name,store));
        await batch.commit();
        setManagementForm(undefined);
        return 'Store added.';
      })}><h2>{tr("Add store")}</h2><label>{tr("Store name")}<input name="name" maxLength={100} required/></label><button className="primary" disabled={!online||task.busy}>{tr("Add store")}</button></form>
      }<div className="lines">{locations.map(location=><button className="list-button" key={location.id} onClick={()=>onStore?.(location.id)}>
        <strong>{location.name}</strong><span className="quiet module-row-value">{tr("Overview")}<Icon name="chevron"/></span></button>)}</div></section>}
      {mode==='staff'&&<><section className="module-metrics finance-metrics" aria-label={tr("Key metrics")}>
        {Object.entries(jobs).map(([key,label])=><article className="panel module-metric" key={key}><span className="module-icon"><Icon name="workers"/></span><span>{tr(label)}</span><strong>{staff?.filter(row=>row.active&&(row.job??'cashier')===key).length??'—'}</strong></article>)}
        <article className="panel module-metric"><span className="module-icon"><Icon name="history"/></span><span>{tr("Disabled")}</span><strong>{staff?.filter(row=>!row.active).length??'—'}</strong></article>
      </section>
      {staff&&<WorkerStats session={session} workers={staff} onOpen={onStaff}/>}
      <section className="panel module-card"><div className="row between wrap"><div className="module-card-heading"><Icon name="workers"/><h2>{tr("Worker access")}</h2></div>
        <button type="button" className="module-inline" aria-expanded={managementForm==='worker'} onClick={()=>setManagementForm(managementForm==='worker'?undefined:'worker')}><Icon name="plus"/>{tr("Add worker")}</button></div>
      {managementForm==='worker'&&<form className="module-detail stack" onSubmit={e=>submit(e,async fields=>{const result=await addCashier(fields);setManagementForm(undefined);return result;})}><h2>{tr("Add worker")}</h2><div className="item-fields">{locationField()}
        <label>{tr("Worker name")}<input name="name" maxLength={100} required/></label>
        <label>{tr("Register ID")}<input name="register" maxLength={32} pattern="[A-Za-z0-9_\-]+" required/></label>
        <label>{tr("Email")}<input name="email" type="email" autoComplete="off" required/></label>
        <label>{tr("Initial password")}<input name="password" type="password" autoComplete="new-password" minLength={12} required/></label></div>
        <WorkerPermissions/>
        <button className="primary" disabled={!online||task.busy}>{tr("Add worker")}</button>
      </form>}
      {staff?.length===0&&<p className="empty">{tr("No workers yet.")}</p>}
        <div className="lines">
        {staff?.map(m=><button key={m.id} className="list-button" onClick={()=>onStaff?.(m.id)}>
          <span><strong>{m.name||m.email||m.id}</strong><br/><small>{tr(jobs[m.job??'cashier'])} · {locations.find(s=>s.id===(m.store??'main'))?.name}</small></span>
          <span className="module-row-value"><small>{tr(m.active?"Active":"Disabled")}</small><Icon name="chevron"/></span>
        </button>)}</div></section></>}

    </>}
    </div></div>;
}

