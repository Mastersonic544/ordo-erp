import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore,plain,Refused} from './store.mjs';
import {useLink} from './client/link.ts';

export async function initializeTestEnvironment({firestore}){
  const folder=mkdtempSync(join(tmpdir(),'ordo-test-')),store=openStore(folder,firestore.rules);
  const row=found=>found?[plain(found.data),found.version]:null;
  useLink({async call(route,body,token){
    // The app sends JSON, so the test does too.
    body=JSON.parse(JSON.stringify(body));
    const uid=token==='*'?null:token;
    try{
      if(route==='db/get')return {status:200,body:{row:row(store.get(uid,body.path))}};
      if(route==='db/query')return {status:200,body:{rows:store.run(uid,body.query).map(([path,found])=>[path,...row(found)])}};
      if(route==='db/commit')return {status:200,body:{version:store.commit(uid,body)}};
    }catch(error){if(error instanceof Refused)return {status:400,body:{code:error.code,error:error.message}};throw error;}
    throw Error('Unexpected '+route);
  },stream:()=>new Promise(()=>{})});
  const database=token=>({kind:'db',path:'',token:()=>token});
  return {
    clearFirestore:async()=>{},
    withSecurityRulesDisabled:work=>work({firestore:()=>database('*')}),
    authenticatedContext:uid=>({firestore:()=>database(uid)}),
    cleanup:async()=>{store.close();rmSync(folder,{recursive:true,force:true});},
  };
}
export const assertFails=promise=>assert.rejects(promise,error=>['permission-denied','PERMISSION_DENIED'].includes(error.code));
