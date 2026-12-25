// Browsers hide randomUUID on a plain http address, and the app names every record with it.
if(!crypto.randomUUID)crypto.randomUUID=()=>{
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=bytes[6]&15|64;bytes[8]=bytes[8]&63|128;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
};
export type FirebaseApp={name:string;options:Record<string,string|undefined>};
const apps=new Map<string,FirebaseApp>();
export function initializeApp(options:FirebaseApp['options'],name='[DEFAULT]'){
  const app={name,options};
  apps.set(name,app);
  return app;
}
export const getApp=(name='[DEFAULT]')=>apps.get(name)!;
export async function deleteApp(app:FirebaseApp){apps.delete(app.name);}
