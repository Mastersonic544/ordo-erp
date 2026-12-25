import { language,tr } from './language';
import { useEffect,useRef,useState,type FormEvent,type ReactNode,type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,type User } from 'firebase/auth';
import { doc,collection,onSnapshot,where,type Query } from 'firebase/firestore';
import { app,outOfQuota,ownServer,usingEmulators,storeDoc,items,canDo,type Business,type Membership,type Product,type Stock,type Sale,type Payment,type Proposal,type Decision,type Count } from './model';
import mark from '../../assets/brand/ordo-mark.png?inline';

export const firebase = app();
export const {auth,db} = firebase;
const workspaceKey='ordo:workspace:'+auth.app.options.projectId;
export function rememberedBusiness() {
  try {
    const id=localStorage.getItem(workspaceKey);
    return id&&/^[a-z0-9_-]{1,80}$/.test(id)?id:ownServer??'atlas';
  } catch {return ownServer??'atlas';}
}
const paths:Record<string,string> = {
  menu:'M4 6h16 M4 12h16 M4 18h16',
  close:'M6 6l12 12 M18 6L6 18',
  manufacturing:'M3 21V10l6 4V9l6 4V5h4l2 16z M7 18h1 M11 18h1 M15 18h1',
  workers:'M3 20v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2 M9.5 5a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M19 8a2 2 0 0 1 0 4 M19 15a3 3 0 0 1 2 3v2',
  finances:'M4 6h16v13H4z M4 10h16 M8 15h3 M15 15h2',
  delivery:'M3 5h11v13H3z M14 9h4l3 4v5h-7 M6 18a2 2 0 1 0 4 0 M15 18a2 2 0 1 0 4 0',
  scrap:'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13 M10 11v5 M14 11v5',
  plus:'M12 5v14 M5 12h14',
  customers:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8',
  suppliers:'M13 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M7.5 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7 M14 7l4-2 4 2v5l-4 2-4-2z M14 7l4 2 4-2 M18 9v5',
  collapse:'M4 4h16v16H4z M9 4v16 M16 9l-3 3 3 3',expand:'M4 4h16v16H4z M9 4v16 M13 9l3 3-3 3',
  quote:'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6',
  stores:'M3 10h18 M5 10v10h14V10 M3 10l2-6h14l2 6 M10 20v-6h4v6',
  home:'M3 10l9-7 9 7v10H3z M9 20v-6h6v6', stock:'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  approvals:'M5 3h14v18H5z M8 12l3 3 5-6', more:'M10 3h4l1 3 2 1 3-.5 2 3-2 2v2l2 2-2 3-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5-2-3 2-2v-2l-2-2 2-3 3 .5 2-1z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
  inbox:'M3 14l3-9h12l3 9v5H3z M3 14h5l2 3h4l2-3h5', sales:'M4 5h2l3 10h9l3-7H7 M9 20h.01 M18 20h.01',
  history:'M4 11a8 8 0 1 1 2 6 M4 4v7h7 M12 8v5l3 2', search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  sync:'M4 12a8 8 0 0 1 14-5l2 2 M20 4v5h-5 M20 12a8 8 0 0 1-14 5l-2-2 M4 20v-5h5',back:'M19 12H5 M12 5l-7 7 7 7', chevron:'M9 6l6 6-6 6', barcode:'M4 5v14 M7 5v14 M11 5v14 M14 5v14 M17 5v14 M20 5v14'
};
export function Icon({name}:{name:string}) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
// Barcode readers type like a keyboard, so a scan made anywhere on the page goes to the search box.
export function useScanToSearch(search:RefObject<HTMLInputElement|null>,active=true){
  useEffect(()=>{
    if(!active)return;
    const typed=(event:KeyboardEvent)=>{
      const input=search.current,target=event.target as HTMLElement;
      if(!input||event.key.length!==1||event.key===' '||event.ctrlKey||event.altKey||event.metaKey)return;
      if(target.isContentEditable||target.matches('textarea,input:not([type=checkbox],[type=radio],[type=button])'))return;
      input.focus();input.select();
    };
    window.addEventListener('keydown',typed);
    return ()=>window.removeEventListener('keydown',typed);
  },[active]);
}
export function MobileMenu({children}:{children:ReactNode}){
  const drawer=useRef<HTMLElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const [opened,setOpened]=useState(false);
  useEffect(()=>{
    if(!opened)return;
    const root=document.getElementById('root');
    if(root)root.inert=true;
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    closeButton.current?.focus();
    const close=()=>setOpened(false);
    window.addEventListener('hashchange',close);
    return ()=>{
      window.removeEventListener('hashchange',close);
      if(root)root.inert=false;
      document.body.style.overflow=overflow;
      trigger.current?.focus();
    };
  },[opened]);
  return <div className="mobile-menu">
    <button ref={trigger} type="button" aria-label={tr("Open menu")} aria-haspopup="dialog" aria-expanded={opened}
      onClick={()=>setOpened(true)}><Icon name="menu"/></button>
    {opened&&createPortal(<div className="menu-overlay" onClick={event=>{
      if(event.target===event.currentTarget)setOpened(false);
    }} onKeyDown={event=>{
      if(event.key==='Escape'){event.preventDefault();setOpened(false);return;}
      if(event.key!=='Tab')return;
      const controls=drawer.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled)');
      if(!controls?.length)return;
      const first=controls[0],last=controls[controls.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }}>
      <section ref={drawer} className="menu-body" role="dialog" aria-modal="true" aria-label={tr("Workspace menu")}>
        <div className="row between"><Logo/><button ref={closeButton} type="button" aria-label={tr("Close menu")} onClick={()=>setOpened(false)}><Icon name="close"/></button></div>
        <div className="menu-links" role="navigation" aria-label={tr("Workspace")} onClick={event=>{
          if(event.target instanceof Element&&event.target.closest('button'))setOpened(false);
        }}>{children}</div>
      </section>
    </div>,document.body)}
  </div>;
}
export const Logo = () => <span className="logo"><img src={mark} alt=""/>ORDO</span>;
export function explain(error:unknown) {
  if (typeof error === 'object' && error && 'code' in error) {
    if (error.code === 'permission-denied') return 'The operation was denied. Check your access and whether the record changed.';
    if (outOfQuota(error)) return 'The database reached its daily limit. Sales are saved on this device; other changes must wait.';
    if (error.code === 'unavailable' || error.code === 'auth/network-request-failed') return 'Connection lost. Reconnect and retry.';
    if (error.code==='reset'||error.code==='auth/too-many-requests') return error instanceof Error?error.message:'';
    if (String(error.code).startsWith('auth/')) return 'Sign-in could not be completed. Check your email and password.';
    return 'The service could not complete the operation. Retry when connected.';
  }
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}
export function useTask() {
  const [message,setMessage]=useState(''), [busy,setBusy]=useState(false);
  const running=useRef(false);
  async function run(action:()=>Promise<void>) {
    if(running.current) return;
    running.current=true;
    setBusy(true);setMessage('');
    try {await action();} catch(e) {setMessage(explain(e));} finally {running.current=false;setBusy(false);}
  }
  return {message,busy,run,clear:()=>setMessage('')};
}
export function useAuth() {
  const [user,setUser] = useState<User|null|undefined>(undefined);
  useEffect(()=>onAuthStateChanged(auth,setUser),[]);
  return user;
}
const phoneShell=(globalThis as {OrdoPhone?:{chooseServer?:()=>void}}).OrdoPhone;
const chooseServer=phoneShell?.chooseServer;
export function SignIn({kind,onTenant,initialBusiness=rememberedBusiness()}:{kind:string;onTenant:(v:string)=>void;initialBusiness?:string}) {
  const [bid,setBid]=useState(initialBusiness),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[notice,setNotice]=useState('');
  const task=useTask();
  const submit=(e:FormEvent)=>{e.preventDefault();void task.run(async()=>{
    await firebase.ready;onTenant(bid.trim().toLowerCase());await signInWithEmailAndPassword(auth,email.trim(),password);
  });};
  return <main className="auth"><form onSubmit={submit}>
    <Logo/><div><h1>{tr("Sign in")}</h1><p className="subtitle">{kind}</p></div>
    {!ownServer&&<label>{tr("Business ID")}<input autoComplete="organization" value={bid} onChange={e=>setBid(e.target.value)} required pattern="[a-zA-Z0-9_\-]{1,80}"/></label>}
    <label>{tr("Email")}<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
    <label>{tr("Password")}<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>
    {task.message&&<p role="alert" className="error">{tr(task.message)}</p>}{notice&&<p role="status">{notice}</p>}
    <button className="primary" disabled={task.busy}>{tr("Sign in")}</button>
    <button type="button" disabled={task.busy||!email} onClick={()=>void task.run(async()=>{
      await sendPasswordResetEmail(auth,email.trim());setNotice(usingEmulators?'Reset requested. In development, retrieve the link from the Auth emulator.':'If this account exists, check your email for a password reset link.');
    })}>{tr("Reset password")}</button>
    {chooseServer&&<button type="button" className="flat" onClick={()=>chooseServer.call(phoneShell)}>{tr("Use my own server")}</button>}
  </form></main>;
}
export type Session = {user:User; bid:string; member:Membership; business:Business};
export function useSession(user:User|null|undefined,bid:string,ownerOnly:boolean) {
  const [business,setBusiness]=useState<Business>(),[member,setMember]=useState<Membership>(),[error,setError]=useState('');
  useEffect(()=>{
    setBusiness(undefined);setMember(undefined);setError('');
    if(!user)return;
    const fail=(e:unknown)=>{if(!outOfQuota(e))setError(explain(e));};
    const stopMember=onSnapshot(storeDoc(db,bid,'members',user.uid),s=>{
      // Opened offline before this account was ever saved here: wait for the connection.
      if(!s.exists()&&s.metadata.fromCache)return;
      const data=s.data() as Membership|undefined;
      if(!data?.active || (ownerOnly&&data.role!=='owner')) {setMember(undefined);setError('This account does not have access to this workspace.');}
      else {
        setMember(data);setError('');
        try {localStorage.setItem(workspaceKey,bid);}catch{/* Storage may be unavailable in a private session. */}
      }
    },fail);
    return stopMember;
  },[user,bid,ownerOnly]);
  useEffect(()=>{
    if(!member)return;
    return onSnapshot(doc(db,'businesses',bid),s=>{if(s.exists())setBusiness(s.data() as Business);},e=>{if(!outOfQuota(e))setError(explain(e));});
  },[member,bid]);
  return {session:user&&business&&member&&!error?{user,bid,member,business}:undefined,error};
}
export function SessionWait({error,businessId='',onTenant}:{error:string;businessId?:string;onTenant?:(id:string)=>void}){
  const [bid,setBid]=useState(businessId);
  const selected=bid.trim().toLowerCase();
  return <main className="auth"><section className="stack"><Logo/>
    <p role="status" className={error?'error':''}>{tr(error||'Loading workspace…')}</p>
    {error&&onTenant&&<form onSubmit={event=>{event.preventDefault();if(selected!==businessId)onTenant(selected);}}>
      <label>{tr("Business ID")}<input value={bid} onChange={event=>setBid(event.target.value)} required pattern="[a-zA-Z0-9_\-]{1,80}"/></label>
      <button className="primary" disabled={selected===businessId}>{tr("Open workspace")}</button>
    </form>}
    <button onClick={()=>void signOut(auth)}>{tr("Sign out")}</button>
  </section></main>;
}
// Security rules let staff list only the records they created, so their queries must say so.
export const ownRecords=({member,user}:Session)=>member.role==='owner'?[]:[where('actor','==',user.uid)];
type Feed = {stores:{id:string;name:string}[]; products:Product[]; stocks:Stock[]; sales:Sale[]; payments:Payment[]; approvalRequests:Proposal[]; approvalDecisions:Decision[]; stockCounts:Count[]};
const blank:Feed={stores:[],products:[],stocks:[],sales:[],payments:[],approvalRequests:[],approvalDecisions:[],stockCounts:[]};
export function useFeed(session:Session,register=false) {
  const [feed,setFeed]=useState<Feed>(blank),[error,setError]=useState(''),[pending,setPending]=useState(Object.keys(blank).length),[online,setOnline]=useState(navigator.onLine);
  const {bid,member,user}=session;
  const sell=canDo(member,'sales');
  const catalog=sell||canDo(member,'quotes')||canDo(member,'manufacturing');
  useEffect(()=>{
    const store=member.store??'main';
    const lists=(Object.keys(blank) as (keyof Feed)[]).filter(name=>
      !['approvalRequests','approvalDecisions'].includes(name) &&
      (!['sales','payments'].includes(name)||sell) &&
      (!['products','stocks'].includes(name)||catalog) &&
      (name!=='stockCounts'||!register) && (name!=='stores'||member.role==='owner'));
    setFeed(blank);
    setError('');
    const confirmed=new Set<string>();
    setPending(lists.length);
    const listeners=lists.map(name=>{
      const actor=member.role==='cashier'&&!['products','stocks'].includes(name)?user.uid:undefined;
      const source=name==='stores'?collection(db,'businesses',bid,'stores'):
        name==='stocks'&&store!=='main'&&register?collection(db,'businesses',bid,'stores',store,'stocks'):items(db,bid,name,actor);
      return onSnapshot(source as Query,{includeMetadataChanges:true},s=>{
        setFeed(old=>({...old,[name]:s.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>({id:d.id,...d.data()}))}));
        if(!s.metadata.fromCache)confirmed.add(name);else confirmed.delete(name);
        setPending(lists.length-confirmed.size);
      },e=>{
        if(!outOfQuota(e)){setError(explain(e));return;}
        confirmed.delete(name);setPending(lists.length-confirmed.size);
      });
    });
    if(member.role==='cashier'&&store!=='main'){
      listeners.push(onSnapshot(storeDoc(db,bid,'stores',store),snap=>{
        if(snap.exists())setFeed(old=>({...old,stores:[{id:snap.id,name:snap.data().name}]}));
      },e=>setError(explain(e))));
    }
    const network=()=>setOnline(navigator.onLine);
    window.addEventListener('online',network);window.addEventListener('offline',network);
    return ()=>{listeners.forEach(stop=>stop());window.removeEventListener('online',network);window.removeEventListener('offline',network);};
  },[bid,member.role,member.store,user.uid,register,sell,catalog]);
  // A device can report a network that leads nowhere, so waiting too long also counts as offline.
  const waiting=online&&pending>0&&!error;
  const [stuck,setStuck]=useState(false);
  useEffect(()=>{
    if(!waiting){setStuck(false);return;}
    const timer=setTimeout(()=>setStuck(true),7000);
    return ()=>clearTimeout(timer);
  },[waiting]);
  return {feed,error,online:online&&pending===0&&!error,loading:waiting&&!stuck};
}
export const Connectivity=({online,loading}:{online:boolean;loading?:boolean})=>
  <span className={'tag '+(online?'ok':'warn')} title={tr(online?'Connected. Sales are saved online.':loading?'Connecting':'No connection. Sales are saved on this device.')}><span className="status-dot"/>{tr(online?'Live':loading?'Connecting':'Local')}</span>;
export const time=(v:{toDate:()=>Date}|undefined,b:Business)=>v?new Intl.DateTimeFormat(language(),{dateStyle:'short',timeStyle:'short',timeZone:b.timezone}).format(v.toDate()):'';
// Names for the accounts that made sales or took payments. Rules let only owners list them.
export function useWorkerNames({bid,member,user}:Session){
  const [names,setNames]=useState<Record<string,string>>({});
  useEffect(()=>member.role==='owner'?onSnapshot(collection(db,'businesses',bid,'members'),snapshot=>
    setNames(Object.fromEntries(snapshot.docs.map(row=>[row.id,row.data().name||row.data().email||(row.data().role==='owner'?tr('Owner'):row.id)]))),()=>{}):
    setNames({[user.uid]:member.name||user.email||user.uid}),[bid,member.role]);
  return names;
}
// Drawing thousands of items at once makes every sale slow, so a list draws a part and adds more near its end.
export function useShown<T>(rows:T[],reset:string,step=120){
  const [state,setState]=useState({reset,count:step});
  const count=state.reset===reset?state.count:step;
  const end=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    if(!end.current||count>=rows.length)return;
    const watch=new IntersectionObserver(seen=>{if(seen.some(entry=>entry.isIntersecting))setState({reset,count:count+step});},{rootMargin:'900px'});
    watch.observe(end.current);
    return ()=>watch.disconnect();
  },[reset,count,rows.length]);
  return {shown:rows.slice(0,count),more:count<rows.length,end};
}
export const refLabel=(id:string)=>id.slice(0,8).toUpperCase();


