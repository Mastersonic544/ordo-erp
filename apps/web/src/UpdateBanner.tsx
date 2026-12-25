import {useEffect,useState} from 'react';
import {isTauri} from '@tauri-apps/api/core';
import {tr} from '../../../packages/contracts/language';

const script=(html:string)=>/\/assets\/index-[\w-]+\.js/.exec(html)?.[0];
// An open tab keeps the version it started with, so compare it with the published one.
export function UpdateBanner(){
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const current=script(document.documentElement.innerHTML);
    if(!current||isTauri())return;
    const check=()=>void fetch('/?version='+Date.now(),{cache:'no-store'}).then(reply=>reply.text()).then(html=>{
      const latest=script(html);
      if(latest&&latest!==current)setReady(true);
    }).catch(()=>{});
    const visible=()=>{if(document.visibilityState==='visible')check();};
    const timer=setInterval(check,300000);
    document.addEventListener('visibilitychange',visible);check();
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[]);
  return ready?<div className="update-banner" role="status"><strong>{tr('A new version of ORDO is ready.')}</strong><button type="button" className="primary" onClick={()=>location.reload()}>{tr('Update now')}</button></div>:null;
}
