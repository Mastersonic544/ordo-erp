import {doc,serverTimestamp,type Firestore,type Timestamp} from 'firebase/firestore';

export type ActivityKind='Item added'|'Item edited'|'Item archived'|'Item restored'|'Opening stock'|'Stock reset'|'Store added'|
  'Cashier added'|'Cashier details updated'|'Cashier access disabled'|'Cashier access restored'|'Cashier sign-in updated'|
  'Customer added'|'Customer edited'|'Business settings updated'|'Material received'|'Production completed'|
  'Supplier added'|'Supplier edited'|'Supplier archived'|'Supplier restored';
export type Activity={id:string;actor:string;kind:ActivityKind;label:string;store:string;change:number;createdAt:Timestamp};
export function activity(db:Firestore,bid:string,actor:string,kind:ActivityKind,label:string,store='',change=0){
  return [doc(db,'businesses',bid,'activity',crypto.randomUUID()),{actor,kind,label,store,change,createdAt:serverTimestamp()}] as const;
}
export function importantEvent(db:Firestore,bid:string,actor:string,kind:'sale'|'stock'|'activity',source:string){
  return [doc(db,'businesses',bid,'notifyEvents',kind+'_'+source),{actor,kind,source,createdAt:serverTimestamp()}] as const;
}
