import {getApp,type FirebaseApp} from './app.ts';
import {ask,ServerError} from './link.ts';

export type User={uid:string;email:string;getIdToken():Promise<string>};
export type Auth={app:FirebaseApp;currentUser:User|null;token?:string;authStateReady():Promise<void>;listeners:Set<(user:User|null)=>void>};
const saved='ordo-session';
const all=new Map<string,Auth>();
const main=(auth:Auth)=>auth.app.name==='[DEFAULT]';
function set(auth:Auth,account?:{uid:string;email:string;token:string}){
  auth.token=account?.token;
  auth.currentUser=account?{uid:account.uid,email:account.email,getIdToken:async()=>account.token}:null;
  if(main(auth))try{if(account)localStorage.setItem(saved,JSON.stringify(account));else localStorage.removeItem(saved);}catch{/* A private window forgets the sign-in. */}
  auth.listeners.forEach(tell=>tell(auth.currentUser));
}
export function getAuth(app=getApp()):Auth{
  let auth=all.get(app.name);
  if(!auth){
    auth={app,currentUser:null,listeners:new Set(),authStateReady:async()=>{}};
    all.set(app.name,auth);
    if(main(auth)){
      try{const account=JSON.parse(localStorage.getItem(saved)??'null');if(account)set(auth,account);}catch{/* Sign in again. */}
      // Another tab may sign in or out.
      globalThis.addEventListener?.('storage',event=>{if((event as StorageEvent).key===saved)location.reload();});
    }
  }
  return auth;
}
// The server no longer knows this sign-in.
export const expired=()=>{const auth=getAuth();if(auth.currentUser)set(auth);};
export const connectAuthEmulator=(..._:unknown[])=>{};
export const inMemoryPersistence='memory';
export const setPersistence=async(..._:unknown[])=>{};
export function onAuthStateChanged(auth:Auth,tell:(user:User|null)=>void){
  auth.listeners.add(tell);
  queueMicrotask(()=>{if(auth.listeners.has(tell))tell(auth.currentUser);});
  return ()=>{auth.listeners.delete(tell);};
}
export async function signInWithEmailAndPassword(auth:Auth,email:string,password:string){
  set(auth,await ask('auth/sign-in',{email,password}));
  return {user:auth.currentUser!};
}
export async function signOut(auth:Auth){
  const token=auth.token;
  set(auth);
  if(token)await ask('auth/sign-out',{},token).catch(()=>{});
}
// The owner's own sign-in is what allows a new account.
export async function createUserWithEmailAndPassword(auth:Auth,email:string,password:string){
  set(auth,await ask('auth/create',{email,password},getAuth().token));
  return {user:auth.currentUser!};
}
export async function deleteUser(user:User){await ask('auth/delete',{},await user.getIdToken());}
export async function sendPasswordResetEmail(..._:unknown[]){
  throw new ServerError('reset','Ask the owner to set a new password in Workers. The owner can use "Reset password" on the server computer.');
}
