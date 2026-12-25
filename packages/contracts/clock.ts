import {addDoc,collection,serverTimestamp,type Firestore,type Timestamp} from 'firebase/firestore';

export type PunchKind='in'|'break'|'back'|'out';
export type Punch={kind:PunchKind;store:string;createdAt:Timestamp};
export type ClockState='off'|'working'|'break';
export type Span={kind:'work'|'break';start:number;end:number};
const longest=16*3600000;

export const clockRef=(db:Firestore,bid:string,worker:string)=>collection(db,'businesses',bid,'members',worker,'clock');
// Punches are only ever added, with the server's time, so nobody can edit hours afterwards.
export const punch=(db:Firestore,bid:string,worker:string,store:string,kind:PunchKind)=>
  addDoc(clockRef(db,bid,worker),{kind,store,createdAt:serverTimestamp()});

// Work and break times from the punches, oldest first. Anything over 16 hours is a missed clock-out and counts for nothing.
export function readClock(punches:{kind:PunchKind;at:number}[],now:number){
  const spans:Span[]=[];
  let open:{kind:Span['kind'];start:number}|undefined,missed=false;
  const close=(end:number)=>{
    if(!open)return;
    if(end-open.start>longest)missed=true;else spans.push({...open,end});
    open=undefined;
  };
  for(const {kind,at} of [...punches].sort((a,b)=>a.at-b.at)){
    if(kind==='out')close(at);
    else if(kind==='break'){if(open?.kind==='work'){close(at);open={kind:'break',start:at};}}
    else if(!open||open.kind==='break'||at-open.start>longest){close(at);open={kind:'work',start:at};}
  }
  let state:ClockState=open?open.kind==='break'?'break':'working':'off';
  if(open){if(now-open.start>longest)state='off';close(now);}
  return {spans,state,missed};
}
export function clockTotals(spans:Span[],from:number,to:number){
  let work=0,rest=0,breaks=0;
  for(const span of spans){
    const time=Math.min(span.end,to)-Math.max(span.start,from);
    if(time<=0)continue;
    if(span.kind==='work')work+=time;else{rest+=time;breaks++;}
  }
  return {work,rest,breaks};
}
export const hoursLabel=(ms:number)=>{const minutes=Math.floor(ms/60000);return Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0');};
