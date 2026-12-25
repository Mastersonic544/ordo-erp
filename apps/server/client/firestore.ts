import {expired,getAuth} from './auth.ts';
import type {FirebaseApp} from './app.ts';
import {ask,link,ServerError} from './link.ts';

export class Timestamp{
  readonly seconds:number;readonly nanoseconds:number;
  constructor(seconds:number,nanoseconds:number){this.seconds=seconds;this.nanoseconds=nanoseconds;}
  static fromMillis(ms:number){const seconds=Math.floor(ms/1000);return new Timestamp(seconds,Math.floor((ms-seconds*1000)*1e6));}
  static fromDate(date:Date){return Timestamp.fromMillis(date.getTime());}
  static now(){return Timestamp.fromMillis(Date.now());}
  toMillis(){return this.seconds*1000+this.nanoseconds/1e6;}
  toDate(){return new Date(this.toMillis());}
  isEqual(other:Timestamp){return this.toMillis()===other.toMillis();}
}
export type DocumentData={[field:string]:any};
export type Firestore={kind:'db';token:()=>string|undefined;path:''};
export type DocumentReference<_T=DocumentData>={kind:'doc';path:string;id:string;firestore:Firestore};
export type Query<_T=DocumentData>={kind:'query';path:string;firestore:Firestore;where:[string,string,unknown][];orderBy:[string,string][];limit?:number};
const now=Symbol('server time');
export const serverTimestamp=():any=>now;
function pack(value:any):any{
  if(value===now)return {$now:true};
  if(value instanceof Timestamp)return {$time:value.toMillis()};
  if(value instanceof Date)return {$time:value.getTime()};
  if(value===null||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map(pack);
  return Object.fromEntries(Object.entries(value).filter(([,item])=>item!==undefined).map(([key,item])=>[key,pack(item)]));
}
function unpack(value:any):any{
  if(value===null||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map(unpack);
  if('$time' in value)return Timestamp.fromMillis(value.$time);
  return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,unpack(item)]));
}

export const initializeFirestore=(_app:FirebaseApp,_settings?:unknown):Firestore=>({kind:'db',token:()=>getAuth().token,path:''});
export const connectFirestoreEmulator=(..._:unknown[])=>{};
export const persistentLocalCache=(settings?:unknown)=>settings;
export const persistentMultipleTabManager=()=>undefined;
type Parent=Firestore|DocumentReference|Query;
const base=(parent:Parent)=>parent.kind==='db'?parent:parent.firestore;
const join=(parent:Parent,parts:string[])=>[parent.path,...parts].filter(Boolean).join('/');
export function doc(parent:Parent,...parts:string[]):DocumentReference{
  const path=join(parent,parts.length?parts:[newId()]);
  return {kind:'doc',path,id:path.slice(path.lastIndexOf('/')+1),firestore:base(parent)};
}
export const collection=(parent:Parent,...parts:string[]):Query=>({kind:'query',path:join(parent,parts),firestore:base(parent),where:[],orderBy:[]});
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(20)),byte=>'ABCDEFGHJKLMNPQRSTUVWXYZabcdefgh'[byte&31]).join('');
type Part=(query:Query)=>Query;
export const where=(field:string,op:string,value:unknown):any=>(q:Query)=>({...q,where:[...q.where,[field,op,value]]});
export const orderBy=(field:string,direction='asc'):any=>(q:Query)=>({...q,orderBy:[...q.orderBy,[field,direction]]});
export const limit=(count:number):any=>(q:Query)=>({...q,limit:count});
export const query=(start:Query,...parts:Part[])=>parts.reduce((q,part)=>part(q),start);

type Row=[path:string,data:DocumentData|undefined];
const live={fromCache:false,hasPendingWrites:false};
export class DocumentSnapshot{
  readonly ref:DocumentReference;readonly id:string;readonly metadata:typeof live;private fields:DocumentData|undefined;
  constructor(db:Firestore,[path,fields]:Row,metadata=live){this.ref=doc(db,path);this.id=this.ref.id;this.fields=fields;this.metadata=metadata;}
  exists(){return this.fields!==undefined;}
  data():any{return this.fields;}
  get(field:string){return this.fields?.[field];}
}
export class QuerySnapshot{
  readonly docs:DocumentSnapshot[];readonly metadata:typeof live;
  constructor(db:Firestore,rows:Row[],metadata=live){this.docs=rows.map(row=>new DocumentSnapshot(db,row,metadata));this.metadata=metadata;}
  get size(){return this.docs.length;}
  get empty(){return !this.docs.length;}
  forEach(work:(row:DocumentSnapshot)=>void){this.docs.forEach(work);}
}
const target=(from:DocumentReference|Query)=>from.kind==='doc'?{doc:from.path}:
  {query:{path:from.path,where:from.where.map(([field,op,value])=>[field,op,pack(value)]),orderBy:from.orderBy,limit:from.limit}};
async function send(db:Firestore,route:string,body:unknown){
  try{return await ask('db/'+route,body,db.token());}
  catch(error){if(error instanceof ServerError&&error.code==='unauthenticated')expired();throw error;}
}
export async function getDocFromServer(ref:DocumentReference){
  const {row}=await send(ref.firestore,'get',{path:ref.path});
  return new DocumentSnapshot(ref.firestore,[ref.path,row?unpack(row[0]):undefined]);
}
export const getDoc=getDocFromServer;
export const getDocFromCache=async(_:DocumentReference):Promise<DocumentSnapshot>=>{throw new ServerError('unavailable');};
export async function getDocsFromServer(from:Query){
  const {rows}=await send(from.firestore,'query',target(from));
  return new QuerySnapshot(from.firestore,rows.map(([path,data]:[string,any])=>[path,unpack(data)]));
}
export const getDocs=getDocsFromServer;

type Write={type:'set'|'update'|'delete';path:string;data?:any};
class Batch{
  writes:Write[]=[];
  set(ref:DocumentReference,data:DocumentData){this.writes.push({type:'set',path:ref.path,data:pack(data)});return this;}
  update(ref:DocumentReference,data:DocumentData){this.writes.push({type:'update',path:ref.path,data:pack(data)});return this;}
  delete(ref:DocumentReference){this.writes.push({type:'delete',path:ref.path});return this;}
}
export const writeBatch=(db:Firestore)=>{
  const batch=new Batch();
  return Object.assign(batch,{commit:async()=>{await send(db,'commit',{writes:batch.writes});}});
};
export const setDoc=async(ref:DocumentReference,data:DocumentData)=>{await send(ref.firestore,'commit',{writes:new Batch().set(ref,data).writes});};
export const updateDoc=async(ref:DocumentReference,data:DocumentData)=>{await send(ref.firestore,'commit',{writes:new Batch().update(ref,data).writes});};
export const deleteDoc=async(ref:DocumentReference)=>{await send(ref.firestore,'commit',{writes:new Batch().delete(ref).writes});};
export const addDoc=async(to:Query,data:DocumentData)=>{const ref=doc(to);await setDoc(ref,data);return ref;};
export async function runTransaction<T>(db:Firestore,work:(t:any)=>Promise<T>):Promise<T>{
  for(let attempt=0;;attempt++){
    const batch=new Batch(),reads=new Map<string,number>();
    const result=await work(Object.assign(batch,{async get(ref:DocumentReference){
      const {row}=await send(db,'get',{path:ref.path});
      reads.set(ref.path,row?.[1]??0);
      return new DocumentSnapshot(db,[ref.path,row?unpack(row[0]):undefined]);
    }}));
    try{
      if(batch.writes.length)await send(db,'commit',{reads:[...reads],writes:batch.writes});
      return result;
    }catch(error){
      if(!(error instanceof ServerError)||error.code!=='aborted'||attempt>=5)throw error;
      await new Promise(resume=>setTimeout(resume,20+Math.random()*80*2**attempt));
    }
  }
}

// What each open list last showed is kept on the device, so ORDO still opens and sells without the server.
const saved=(()=>{
  const open=()=>new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('ordo-last-seen',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('lists');
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  let db:Promise<IDBDatabase>|undefined;
  const work=async<R>(mode:IDBTransactionMode,act:(store:IDBObjectStore)=>IDBRequest<R>)=>{
    if(!('indexedDB' in globalThis))return undefined;
    db??=open();
    const store=(await db).transaction('lists',mode).objectStore('lists');
    return new Promise<R|undefined>(resolve=>{const request=act(store);request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(undefined);});
  };
  return {
    read:(key:string)=>work('readonly',store=>store.get(key)).catch(()=>undefined) as Promise<[string,any][]|undefined>,
    write:(key:string,rows:[string,any][])=>void work('readwrite',store=>store.put(rows,key)).catch(()=>{}),
    clear:()=>work('readwrite',store=>store.clear()).catch(()=>{}),
  };
})();
export const clearIndexedDbPersistence=async(_:Firestore)=>{await saved.clear();};
export const terminate=async(_:Firestore)=>{line.close();};

type Watch={db:Firestore;target:any;key:string;rows:Map<string,[any,DocumentData]>;ids:string[];online:boolean;shown:boolean;metadata:boolean;timer?:ReturnType<typeof setTimeout>;
  show(rows:Row[],fromCache:boolean):void;fail(error:ServerError):void};
const line=(()=>{
  const watches=new Map<number,Watch>();
  let next=1,client='',running=false,stop=new AbortController();
  const tell=(watch:Watch,fromCache:boolean)=>{watch.shown=true;watch.show(watch.ids.map(id=>[id,watch.rows.get(id)![1]]),fromCache);};
  const start=(id:number,watch:Watch)=>send(watch.db,'watch',{client,id,...watch.target}).catch(error=>{
    // A lost line is retried as a whole; only a real refusal belongs to this list.
    if(error instanceof ServerError&&!['unavailable','no-client'].includes(error.code)&&watches.delete(id))watch.fail(error);
  });
  function receive(message:any){
    if(message.client){client=message.client;watches.forEach((watch,id)=>void start(id,watch));return;}
    const watch=watches.get(message.id);
    if(!watch)return;
    if(message.refused){watches.delete(message.id);watch.fail(new ServerError(message.refused));return;}
    for(const [path,data] of message.docs)watch.rows.set(path,[data,unpack(data)]);
    if(message.ids){
      watch.ids=message.ids;
      const keep=new Set(watch.ids);
      for(const path of watch.rows.keys())if(!keep.has(path))watch.rows.delete(path);
    }
    watch.online=true;
    tell(watch,false);
    clearTimeout(watch.timer);
    watch.timer=setTimeout(()=>saved.write(watch.key,watch.ids.flatMap(id=>watch.rows.has(id)?[[id,watch.rows.get(id)![0]]]:[])),700);
  }
  async function lost(){
    client='';
    for(const watch of watches.values()){
      if(!watch.shown){
        const rows=await saved.read(watch.key);
        if(watch.shown)continue;
        if(rows){watch.ids=rows.map(([path])=>path);watch.rows=new Map(rows.map(([path,data])=>[path,[data,unpack(data)]]));}
        tell(watch,true);
      }else if(watch.online&&watch.metadata)tell(watch,true);
      watch.online=false;
    }
  }
  async function run(){
    if(running)return;
    running=true;
    for(let wait=500;watches.size;wait=Math.min(wait*2,8000)){
      const began=Date.now();
      stop=new AbortController();
      const db=[...watches.values()][0].db;
      try{await link().stream(db.token(),receive,stop.signal);}catch{/* Tried again below. */}
      if(!watches.size)break;
      await lost();
      if(Date.now()-began>10000)wait=500;
      await new Promise<void>(resume=>{
        const timer=setTimeout(done,wait);
        function done(){clearTimeout(timer);globalThis.removeEventListener?.('online',done);resume();}
        globalThis.addEventListener?.('online',done);
      });
    }
    running=false;
  }
  globalThis.addEventListener?.('offline',()=>stop.abort());
  return {
    add(watch:Watch){
      const id=next++;
      watches.set(id,watch);
      if(client)void start(id,watch);else if(running&&typeof navigator!=='undefined'&&navigator.onLine===false)void lost();
      void run();
      return ()=>{
        if(!watches.delete(id))return;
        if(client)void send(watch.db,'unwatch',{client,id}).catch(()=>{});
        // Moving to another screen closes lists and opens new ones, so the line stays up for a moment.
        if(!watches.size)setTimeout(()=>{if(!watches.size){client='';stop.abort();}},3000);
      };
    },
    close(){watches.clear();client='';stop.abort();},
  };
})();
type Options={includeMetadataChanges?:boolean};
export function onSnapshot(from:DocumentReference,next:(snapshot:DocumentSnapshot)=>void,error?:(error:any)=>void):()=>void;
export function onSnapshot(from:Query,next:(snapshot:QuerySnapshot)=>void,error?:(error:any)=>void):()=>void;
export function onSnapshot(from:Query,options:Options,next:(snapshot:QuerySnapshot)=>void,error?:(error:any)=>void):()=>void;
export function onSnapshot(from:any,...rest:any[]){
  const options:Options=typeof rest[0]==='function'?{}:rest.shift();
  const [next,error]=rest as [(snapshot:any)=>void,((error:any)=>void)?];
  const wanted=target(from),db:Firestore=from.firestore;
  let open=true;
  const stop=line.add({db,target:wanted,key:(getAuth().currentUser?.uid??'')+JSON.stringify(wanted),rows:new Map(),ids:[],online:false,shown:false,metadata:!!options.includeMetadataChanges,
    show:(rows,fromCache)=>{if(open)next(from.kind==='doc'?new DocumentSnapshot(db,rows[0]??[from.path,undefined],{fromCache,hasPendingWrites:false}):new QuerySnapshot(db,rows,{fromCache,hasPendingWrites:false}));},
    fail:problem=>{if(open)error?.(problem);}});
  return ()=>{open=false;stop();};
}
