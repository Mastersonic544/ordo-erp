import {collection,doc,getDocFromServer,onSnapshot,query,runTransaction,where,type Firestore} from 'firebase/firestore';
import {activity} from './activity.ts';

export type Customer = {id:string;name:string;store:string};
export type CustomerDetails = {phone:string;address:string;notes:string;fiscalId?:string};
const nameKey=(name:string)=>name.toLowerCase();
export const cleanCustomerName=(name:string)=>name.trim().replace(/\s+/g,' ');
const defaults:CustomerDetails={phone:'',address:'',notes:''};

export function watchCustomers(db:Firestore,bid:string,store:string,onData:(rows:Customer[])=>void,onError:(e:unknown)=>void){
  const source=collection(db,'businesses',bid,'customers');
  return onSnapshot(store?query(source,where('store','==',store)):source,snapshot=>
    onData(snapshot.docs.map(d=>({id:d.id,...d.data()} as Customer))),onError);
}

export async function readCustomerDetails(db:Firestore,bid:string,id:string):Promise<CustomerDetails>{
  return (await getDocFromServer(doc(db,'businesses',bid,'customerDetails',id))).data() as CustomerDetails??defaults;
}

export async function saveCustomer(db:Firestore,bid:string,store:string,name:string,details:CustomerDetails=defaults,existing?:Customer,actor?:string){
  const clean=cleanCustomerName(name);
  if(!clean||clean.length>120||clean.includes('/')||clean==='.'||clean==='..')throw Error('Enter a valid customer name.');
  if(details.phone.length>40||details.address.length>300||details.notes.length>500)throw Error('Check the customer details length.');
  if((details.fiscalId?.length??0)>40)throw Error('Check the matricule fiscal length.');
  const customer:Customer={id:existing?.id??crypto.randomUUID(),name:clean,store};
  const entry=doc(db,'businesses',bid,'customers',customer.id);
  const info=doc(db,'businesses',bid,'customerDetails',customer.id);
  const reserved=doc(db,'businesses',bid,'customerNameKeys',nameKey(clean));
  try{
    await runTransaction(db,async tx=>{
      const latest=existing?(await tx.get(entry)).data():undefined;
      if(existing&&(!latest||latest.name!==existing.name))throw Error('The customer changed. Reopen their profile.');
      const nameChanged=!existing||nameKey(latest?.name??'')!==nameKey(clean);
      if(nameChanged&&(await tx.get(reserved)).exists())throw Error('That customer name is already in use. Add a distinguishing name or number.');
      if(nameChanged){
        tx.set(reserved,{customer:customer.id,store});
        if(existing)tx.delete(doc(db,'businesses',bid,'customerNameKeys',nameKey(latest?.name)));
      }
      tx.set(entry,{name:clean,store});
      tx.set(info,details);
      if(actor)tx.set(...activity(db,bid,actor,existing?'Customer edited':'Customer added',clean,store));
    });
  }catch(error){
    if(!existing&&error instanceof Error&&'code' in error&&error.code==='permission-denied')
      throw Error('That customer name may already be in use. Add a distinguishing name or number.');
    throw error;
  }
  return customer;
}
