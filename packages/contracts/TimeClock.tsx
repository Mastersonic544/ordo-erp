import {useEffect,useState} from 'react';
import {onSnapshot,orderBy,query,Timestamp,where} from 'firebase/firestore';
import {tr} from './language';
import {clockRef,punch,readClock,type Punch,type PunchKind} from './clock';
import {db,explain,type Session} from './ui';

// Workers clock in, take breaks and clock out from here. Owners see the result in Workers.
export function TimeClock({session,online}:{session:Session;online:boolean}){
  const {bid,user,member}=session;
  const [punches,setPunches]=useState<{kind:PunchKind;at:number}[]>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>onSnapshot(query(clockRef(db,bid,user.uid),where('createdAt','>=',Timestamp.fromMillis(Date.now()-86400000)),orderBy('createdAt')),snapshot=>
    setPunches(snapshot.docs.map(row=>row.data({serverTimestamps:'estimate'}) as Punch).map(row=>({kind:row.kind,at:row.createdAt.toMillis()}))),()=>setPunches(undefined)),[bid,user.uid]);
  if(!punches)return null;
  const {state}=readClock(punches,Date.now());
  const add=async(kind:PunchKind)=>{
    setBusy(true);setError('');
    try{await punch(db,bid,user.uid,member.store??'main',kind);}catch(problem){setError(explain(problem));}finally{setBusy(false);}
  };
  const button=(kind:PunchKind,label:string)=><button type="button" disabled={busy||!online} onClick={()=>void add(kind)}>{tr(label)}</button>;
  return <div className={'time-clock time-clock-'+state} title={error?tr(error):undefined}><span className="time-clock-light" aria-hidden="true"/>
    {state==='off'?button('in','Clock in'):state==='break'?button('back','Back to work'):<>{button('break','Break')}{button('out','Clock out')}</>}
    {error&&<span role="alert" className="visually-hidden">{tr(error)}</span>}</div>;
}
