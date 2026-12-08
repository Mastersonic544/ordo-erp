import { tr } from '../../../packages/contracts/language';
import { isTauri } from '@tauri-apps/api/core';
import { useEffect,useState,type FormEvent } from 'react';
import { deleteApp,initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword,deleteUser,inMemoryPersistence,setPersistence,signInWithEmailAndPassword } from 'firebase/auth';
import { collection,getDocFromServer,onSnapshot,runTransaction,writeBatch } from 'firebase/firestore';
import { makeAuth,parseMoney,parseUnitCost,stockDoc,storeDoc,tokens,usingEmulators,workerTasks,type Product,type Membership,type WorkerTask } from '../../../packages/contracts/model';
import { db,useTask,type Session } from '../../../packages/contracts/ui';
import { parseVatRate,tunisiaVatRates } from '../../../packages/contracts/vat';
import {activity,importantEvent} from '../../../packages/contracts/activity';

type Store = {id:string;name:string};
type Cashier = Membership&{id:string;email?:string;name?:string};
const taskLabels:Record<WorkerTask,string>={sales:'Complete sales and take payments',customers:'Add customers',quotes:'Create and access devis'};

export function Manage({session,stores,products,mode,item,initialStore='main',online,staffId,onStore,onStaff}:{session:Session;stores:Store[];products:Product[];mode:'item'|'manage';item?:Product;initialStore?:string;online:boolean;staffId?:string;onStore?:(id:string)=>void;onStaff?:(id:string)=>void}){
  const task=useTask();
  const [notice,setNotice]=useState('');
  const configuredVat=item?.vatRateBps;
  const [vatChoice,setVatChoice]=useState(()=>configuredVat===undefined?'':configuredVat===0?'0':
    tunisiaVatRates.some(rate=>rate*100===configuredVat)?String(configuredVat/100):'custom');
  const {bid,business}=session;
  const [supplier,setSupplier]=useState(item?undefined:'');
  useEffect(()=>{
    if(!item)return;
    return onSnapshot(storeDoc(db,bid,'productPrivate',item.id),snapshot=>{
      setSupplier(snapshot.data()?.supplier??'');
    });
  },[bid,item?.id]);
  const [staff,setStaff]=useState<Cashier[]>();
  const selected=staff?.find(cashier=>cashier.id===staffId);
  useEffect(()=>{
    if(mode!=='manage')return;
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
      if(!item&&!staffId){form.reset();setVatChoice('');}
    });
  }
  const value=(data:FormData,name:string)=>String(data.get(name)??'').trim();
  const locationField=(initial=initialStore)=> <label>{tr("Store")}<select name="store" defaultValue={initial}>{locations.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>;
  async function addItem(data:FormData) {
    const field=(name:string)=>value(data,name);
    const supply=field('supplier');
    const rate=field('vatChoice');
    if(!rate&&!item)throw Error('Choose a TVA rate.');
    const vat=rate?{vatRateBps:parseVatRate(rate==='custom'?field('customVat'):rate)}:{};
    if(item){
      const ref=storeDoc(db,bid,'products',item.id);
      const price=parseMoney(field('price'),business.exponent),name=field('name');
      if(!name||price<1||price>100_000_000)throw Error('Enter an item name and a valid selling price.');
      await runTransaction(db,async t=>{
        const latest=(await t.get(ref)).data();
        if(latest?.version!==item.version)throw Error('The item changed. Reopen it and try again.');
        const active=data.get('active')==='on';
        t.update(ref,{name,category:field('category'),price,...vat,active,version:item.version+1});
        t.set(storeDoc(db,bid,'productPrivate',item.id),{supplier:supply});
        const event=activity(db,bid,session.user.uid,active===item.active?'Item edited':active?'Item restored':'Item archived',name);
        t.set(...event);
        if(item.active&&!active)t.set(...importantEvent(db,bid,session.user.uid,'activity',event[0].id));
      });
      return 'Item updated.';
    }
    const sku=crypto.randomUUID().toUpperCase(), barcode=field('barcode');
    if(barcode&&!/^[A-Za-z0-9_-]{1,80}$/.test(barcode))throw Error('Use letters, digits, hyphens or underscores in the barcode.');
    const id='sku_'+sku;
    const product=storeDoc(db,bid,'products',id);
    const batch=writeBatch(db);
    const price=parseMoney(field('price'),business.exponent);
    if(price<1||price>100_000_000)throw Error('Enter a selling price in range.');
    const name=field('name');
    if(!name)throw Error('Enter the item name.');
    if(barcode&&products.some(p=>p.barcode.toLowerCase()===barcode.toLowerCase()))
      throw Error('An item already uses this barcode.');
    if(barcode)batch.set(storeDoc(db,bid,'barcodes',barcode.toLowerCase()),{product:id});
    batch.set(product,{name,sku,barcode,category:field('category'),unit:'each',price,...vat,active:true,version:1});
    if(supply)batch.set(storeDoc(db,bid,'productPrivate',id),{supplier:supply});
    const store=field('store');
    const unitCost=parseUnitCost(field('unitCost'),business.exponent);
    if(unitCost===undefined)throw Error('Enter the purchase price per unit.');
    const costRef=crypto.randomUUID();
    batch.set(storeDoc(db,bid,'stockCosts',costRef),{store,product:id,unitCost});
    batch.set(stockDoc(db,bid,store,id),{quantity:Number(field('quantity')),threshold:Number(field('threshold')),version:1,costRef});
    batch.set(...activity(db,bid,session.user.uid,'Item added',name,store,Number(field('quantity'))));
    await batch.commit();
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
          t.set(target,{email,name:value(data,'name'),active:true,role:'cashier',register:value(data,'register'),store:value(data,'store'),tasks:data.getAll('tasks')});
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
    batch.update(ref,{name,store:value(data,'store'),register:value(data,'register'),tasks:data.getAll('tasks')});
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
  if(staffId)return <div className="stack">
    <h1>{selected?.name||selected?.email||tr("Worker access")}</h1>
    {task.message&&<p role="alert" className="error">{tr(task.message)}</p>}
    {notice&&<p role="status" className="ok">{tr(notice)}</p>}
    {selected?<div className="management-grid">
      <form key={selected.id} className="panel stack" onSubmit={e=>submit(e,saveCashier)}>
        <h2>{tr("Worker details")}</h2>
        <label>{tr("Worker name")}<input name="name" maxLength={100} defaultValue={selected.name} required/></label>
        {locationField(selected.store??'main')}
        <label>{tr("Register ID")}<input name="register" maxLength={32} pattern="[A-Za-z0-9_\-]+" defaultValue={selected.register} required/></label>
        <fieldset className="stack worker-tasks"><legend>{tr("Assigned tasks")}</legend>{workerTasks.map(name=><label className="row" key={name}><input type="checkbox" name="tasks" value={name} defaultChecked={(selected.tasks??workerTasks).includes(name)}/>{tr(taskLabels[name])}</label>)}</fieldset>
        <button className="primary" disabled={!online||task.busy}>{tr("Save worker")}</button>
      </form>
      <section className="panel stack">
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
      {!usingEmulators&&<form className="panel stack" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget;
        const data=new FormData(form);
        void task.run(async()=>{setNotice('');setNotice(await changeCashierLogin(data));form.reset();});
      }}>
        <h2>{tr("Worker sign-in")}</h2>
        <p className="quiet">{selected.email}</p>
        <label>{tr("New email")}<input type="email" name="email" maxLength={254} autoComplete="off"/></label>
        <label>{tr("New password")}<input type="password" name="password" minLength={8} maxLength={128} autoComplete="new-password"/></label>
        <button className="primary" disabled={!online||task.busy}>{tr("Update sign-in")}</button>
      </form>}
    </div>:<p role="status">{tr(staff?"Cashier unavailable.":"Loading cashier…")}</p>}
  </div>;
  return <div className="stack"><h1>{mode==='item'?(item?'Edit item':'Add item'):'Stores and staff'}</h1>
    {task.message&&<p role="alert" className="error">{tr(task.message)}</p>}{notice&&<p role="status" className="ok">{tr(notice)}</p>}
    <div className="management-grid">
    {mode==='item'?<form className="panel stack" onSubmit={e=>submit(e,addItem)}>
      <label>{tr("Item name")}<input name="name" maxLength={120} defaultValue={item?.name} required/></label>
      <div className="form-fields">
        <label>{tr("Category")}<input name="category" maxLength={80} defaultValue={item?.category}/></label>
        <label>{tr("Supplier name")}<input name="supplier" maxLength={120} key={supplier===undefined?'loading':'supplier'} defaultValue={supplier} disabled={supplier===undefined}/></label>
        {!item&&<label>{tr("Barcode")}<input name="barcode" maxLength={80}/></label>}
      </div>
      <div className="form-fields">
        <label>{tr("Selling price (TTC)")} ({business.currency})<input name="price" inputMode="decimal" defaultValue={item?(item.price/10**business.exponent).toFixed(business.exponent):undefined} required/></label>
        <label>{tr("TVA rate")}<select name="vatChoice" value={vatChoice} onChange={e=>setVatChoice(e.target.value)} required={!item}>
          <option value="" disabled>{tr(item?"TVA unconfigured":"Choose a TVA rate.")}</option>
          <option value="0">{tr("No TVA")}</option>
          {tunisiaVatRates.map(rate=><option key={rate} value={rate}>{rate}%</option>)}
          <option value="custom">{tr("Custom")}</option>
        </select></label>
        {vatChoice==='custom'&&<label>{tr("Custom TVA rate (%)")}<input name="customVat" inputMode="decimal" defaultValue={configuredVat===undefined?undefined:String(configuredVat/100)} required/></label>}
      </div>
      <p className="quiet">{tr("Enter the price the customer pays, with any TVA already included.")}</p>
      {!item&&<div className="form-fields">
        <label>{tr("Purchase price per unit")} ({business.currency})<input name="unitCost" inputMode="decimal" required/></label>
        <p className="quiet">{tr("Exclude only the supplier TVA your business can recover.")}</p>
      </div>}
      {item?<label className="row"><input type="checkbox" name="active" defaultChecked={item.active}/> {tr("Active item (uncheck to archive)")}</label>:<>{locationField()}<div className="form-fields"><label>{tr("Opening quantity")}<input name="quantity" type="number" min="0" max="1000000" step="1" defaultValue="0" required/></label><label>{tr("Low-stock threshold")}<input name="threshold" type="number" min="0" max="1000000" step="1" defaultValue="2" required/></label></div></>}
      <button className="primary" disabled={!online||task.busy||supplier===undefined}>{item?tr("Save item"):tr("Add item")}</button>
    </form>:<>
      <section className="panel stack"><h2>{tr("Stores")}</h2><div className="lines">{locations.map(location=><button className="list-button" key={location.id} onClick={()=>onStore?.(location.id)}><strong>{location.name}</strong><span className="quiet">{tr("Overview")}</span></button>)}</div></section>
      <form className="panel stack" onSubmit={e=>submit(e,async data=>{
        const name=value(data,'name');
        if(!name)throw Error('Enter the store name.');
        const batch=writeBatch(db);
        const store=crypto.randomUUID();
        batch.set(storeDoc(db,bid,'stores',store),{name});
        batch.set(...activity(db,bid,session.user.uid,'Store added',name,store));
        await batch.commit();
        return 'Store added.';
      })}><h2>{tr("Add store")}</h2><label>{tr("Store name")}<input name="name" maxLength={100} required/></label><button className="primary" disabled={!online||task.busy}>{tr("Add store")}</button></form>
      <form className="panel stack" onSubmit={e=>submit(e,addCashier)}><h2>{tr("Add worker")}</h2>{locationField()}
        <label>{tr("Worker name")}<input name="name" maxLength={100} required/></label>
        <label>{tr("Register ID")}<input name="register" maxLength={32} pattern="[A-Za-z0-9_\-]+" required/></label>
        <label>{tr("Email")}<input name="email" type="email" autoComplete="off" required/></label>
        <label>{tr("Initial password")}<input name="password" type="password" autoComplete="new-password" minLength={12} required/></label>
        <fieldset className="stack worker-tasks"><legend>{tr("Assigned tasks")}</legend>{workerTasks.map(name=><label className="row" key={name}><input type="checkbox" name="tasks" value={name} defaultChecked/>{tr(taskLabels[name])}</label>)}</fieldset>
        <button className="primary" disabled={!online||task.busy}>{tr("Add worker")}</button>
      </form>
      <section className="panel stack"><h2>{tr("Worker access")}</h2>{staff?.length===0&&<p className="quiet">{tr("No workers yet.")}</p>}
        {staff?.map(m=><button key={m.id} className="list-button" onClick={()=>onStaff?.(m.id)}>
          <span><strong>{m.name||m.email||m.id}</strong><br/><small>{locations.find(s=>s.id===(m.store??'main'))?.name}</small></span>
          <small>{tr(m.active?"Active":"Disabled")}</small>
        </button>)}</section>

    </>}
    </div></div>;
}

