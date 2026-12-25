// The shop's database: every record is a JSON document in one SQLite file.
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {existsSync,mkdirSync,readdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {compileRules,same,Time} from './rules.mjs';

export class Refused extends Error{constructor(code,message=code==='permission-denied'?'PERMISSION_DENIED':code){super(message);this.code=code;}}
// Dates travel as {"$time":ms}; {"$now":true} asks the server for its own clock.
export const revive=(value,now)=>value===null||typeof value!=='object'?value:Array.isArray(value)?value.map(item=>revive(item,now)):
  '$time' in value?new Time(Math.trunc(Number(value.$time))):value.$now?(now?new Time(now):bad()):
  Object.fromEntries(Object.entries(value).map(([key,item])=>[key,revive(item,now)]));
export const plain=value=>value instanceof Time?{$time:value.ms}:value===null||typeof value!=='object'?value:Array.isArray(value)?value.map(plain):
  Object.fromEntries(Object.entries(value).map(([key,item])=>[key,plain(item)]));
function bad(message='The request was not understood.'){throw new Refused('invalid-argument',message);}
const goodPath=path=>typeof path==='string'&&path.length<700&&/^[^/]+(\/[^/]+)*$/.test(path)&&!path.split('/').some(part=>part==='.'||part==='..');
const isDocument=path=>goodPath(path)&&path.split('/').length%2===0;
const isCollection=path=>goodPath(path)&&path.split('/').length%2===1;
const hashed=token=>createHash('sha256').update(token).digest('hex');
const scramble=(password,salt)=>scryptSync(password.normalize('NFKC'),salt,64);

export function openStore(folder,rulesText){
  mkdirSync(folder,{recursive:true});
  const db=new DatabaseSync(join(folder,'ordo.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS docs(path TEXT PRIMARY KEY, parent TEXT NOT NULL, data TEXT NOT NULL, version INTEGER NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS docs_parent ON docs(parent);
    CREATE TABLE IF NOT EXISTS users(uid TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, expires INTEGER NOT NULL);`);
  const allowed=compileRules(rulesText);
  const rows={
    one:db.prepare('SELECT data,version FROM docs WHERE path=?'),
    list:db.prepare('SELECT path,data,version FROM docs WHERE parent=?'),
    put:db.prepare('INSERT INTO docs(path,parent,data,version) VALUES(?,?,?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data,version=excluded.version'),
    drop:db.prepare('DELETE FROM docs WHERE path=?'),
  };
  let version=db.prepare('SELECT COALESCE(MAX(version),0) AS top FROM docs').get().top;
  // Collections stay in memory after their first use.
  const collections=new Map();
  const parentOf=path=>path.slice(0,path.lastIndexOf('/'));
  function collection(parent){
    let found=collections.get(parent);
    if(!found){
      found=new Map(rows.list.all(parent).map(row=>[row.path,{data:revive(JSON.parse(row.data)),version:row.version}]));
      collections.set(parent,found);
    }
    return found;
  }
  const lookup=path=>collection(parentOf(path)).get(path);
  const watchers=new Set();

  function mayRead(uid,action,path,data,onResource){
    return allowed({action,path,uid,time:Date.now(),before:p=>lookup(p)?.data,after:p=>lookup(p)?.data,resource:data,onResource});
  }
  function get(uid,path){
    if(!isDocument(path))bad();
    const row=lookup(path);
    if(uid!==null&&!mayRead(uid,'get',path,row?.data))throw new Refused('permission-denied');
    return row;
  }
  const rank=value=>value instanceof Time?value.ms:value;
  function run(uid,query){
    if(!isCollection(query?.path))bad();
    const {path,where=[],orderBy=[],limit}=query;
    const tests={'==':same,'<':(a,b)=>rank(a)<rank(b),'<=':(a,b)=>rank(a)<=rank(b),'>':(a,b)=>rank(a)>rank(b),'>=':(a,b)=>rank(a)>=rank(b)};
    const conditions=where.map(([field,op,value])=>[field,tests[op]??bad(),revive(value)]);
    let found=[...collection(path)].filter(([,row])=>conditions.every(([field,test,value])=>{
      const own=row.data[field];
      return own!==undefined&&(own instanceof Time)===(value instanceof Time)&&typeof own===typeof value&&test(own,value);
    })&&orderBy.every(([field])=>row.data[field]!==undefined));
    found.sort((a,b)=>{
      for(const [field,direction] of orderBy){
        const x=rank(a[1].data[field]),y=rank(b[1].data[field]);
        if(x!==y)return (x<y?-1:1)*(direction==='desc'?-1:1);
      }
      return (a[0]<b[0]?-1:1)*(orderBy.at(-1)?.[1]==='desc'?-1:1);
    });
    if(Number.isInteger(limit))found=found.slice(0,limit);
    if(uid!==null){
      // Like Firestore, the filters alone must prove the list is allowed, whatever it holds today.
      const filters=Object.fromEntries(where.filter(([,op])=>op==='==').map(([field,,value])=>[field,revive(value)]));
      for(const [name,row] of [[path+'/any',{data:filters}],...found]){
        let looked=false;
        if(!mayRead(uid,'list',name,row.data,()=>{looked=true;}))throw new Refused('permission-denied');
        if(!looked)break;
      }
    }
    return found;
  }
  function commit(uid,{reads=[],writes=[]}){
    if(!Array.isArray(reads)||!Array.isArray(writes)||writes.length>500)bad();
    for(const [path,seen] of reads)if((lookup(path)?.version??0)!==seen)throw new Refused('aborted','The record changed.');
    const now=Date.now(),next=new Map();
    const after=path=>next.has(path)?next.get(path):lookup(path)?.data;
    const steps=[];
    for(const write of writes){
      if(!write||!isDocument(write.path))bad();
      const current=after(write.path);
      let data;
      if(write.type==='delete')data=undefined;
      else if(write.type==='set')data=revive(write.data,now);
      else if(write.type==='update'){
        if(!current)throw new Refused('not-found','The record no longer exists.');
        data={...current,...revive(write.data,now)};
      }else bad();
      next.set(write.path,data);
      steps.push(write.path);
    }
    if(uid!==null)for(const path of new Set(steps)){
      const old=lookup(path)?.data,data=next.get(path);
      const action=data===undefined?'delete':old===undefined?'create':'update';
      if(!allowed({action,path,uid,time:now,before:p=>lookup(p)?.data,after,resource:old,next:data}))throw new Refused('permission-denied');
    }
    version++;
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const [path,data] of next)if(data===undefined)rows.drop.run(path);else rows.put.run(path,parentOf(path),JSON.stringify(plain(data)),version);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    for(const [path,data] of next)if(data===undefined)collection(parentOf(path)).delete(path);else collection(parentOf(path)).set(path,{data,version});
    const touched=new Set([...next.keys()].flatMap(path=>[path,parentOf(path)]));
    // Permissions live in member records, so a change there refreshes every open list.
    const members=[...next.keys()].some(path=>path.split('/')[2]==='members');
    for(const watcher of [...watchers])if(members||touched.has(watcher.path))watcher.refresh();
    return version;
  }
  function watch(uid,target,send,deny){
    const known=new Map();
    let order='',first=true;
    const watcher={path:target.doc??target.query?.path,refresh(){
      try{
        const found=target.doc?[[target.doc,get(uid,target.doc)]].filter(([,row])=>row):run(uid,target.query);
        const changed=[],ids=found.map(([path])=>path);
        for(const [path,row] of found)if(known.get(path)!==row.version)changed.push([path,plain(row.data),row.version]);
        const text=ids.join('\n');
        if(!first&&!changed.length&&text===order)return;
        known.clear();for(const [path,row] of found)known.set(path,row.version);
        send({docs:changed,...(first||text!==order?{ids}:{})});
        order=text;first=false;
      }catch(error){
        watchers.delete(watcher);
        deny(error instanceof Refused?error.code:'internal');
      }
    }};
    watchers.add(watcher);watcher.refresh();
    return ()=>watchers.delete(watcher);
  }

  const userRow=db.prepare('SELECT * FROM users WHERE email=?');
  const users={
    count:()=>db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
    byId:uid=>db.prepare('SELECT uid,email FROM users WHERE uid=?').get(uid),
    create(email,password){
      const clean=users.check(email,password);
      if(userRow.get(clean))throw new Refused('auth/email-already-in-use','An account already uses this email.');
      const uid=randomBytes(15).toString('base64url'),salt=randomBytes(16);
      db.prepare('INSERT INTO users(uid,email,salt,hash) VALUES(?,?,?,?)').run(uid,clean,salt,scramble(password,salt));
      return {uid,email:clean};
    },
    check(email,password){
      const clean=String(email??'').trim().toLowerCase();
      if(clean.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))throw new Refused('auth/invalid-email','Enter a valid email.');
      if(typeof password!=='string'||password.length<8||password.length>128)throw new Refused('auth/weak-password','Use a password of 8 to 128 characters.');
      return clean;
    },
    signIn(email,password){
      const row=userRow.get(String(email??'').trim().toLowerCase());
      // Work just as long for an unknown email, so the answer time says nothing.
      const given=scramble(String(password??'').slice(0,128),row?.salt??Buffer.alloc(16));
      if(!row||!timingSafeEqual(given,Buffer.from(row.hash)))throw new Refused('auth/invalid-credential','Wrong email or password.');
      return {uid:row.uid,email:row.email};
    },
    change(uid,{email,password}){
      const current=users.byId(uid);
      if(!current)throw new Refused('not-found','Account not found.');
      const clean=users.check(email??current.email,password??'unchanged-password');
      const owner=userRow.get(clean);
      if(owner&&owner.uid!==uid)throw new Refused('auth/email-already-in-use','An account already uses this email.');
      db.prepare('UPDATE users SET email=? WHERE uid=?').run(clean,uid);
      if(password){
        const salt=randomBytes(16);
        db.prepare('UPDATE users SET salt=?,hash=? WHERE uid=?').run(salt,scramble(password,salt),uid);
        db.prepare('DELETE FROM sessions WHERE uid=?').run(uid);
      }
    },
    remove:uid=>void db.prepare('DELETE FROM users WHERE uid=?').run(uid),
    openSession(uid){
      const token=randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
      db.prepare('INSERT INTO sessions(token,uid,expires) VALUES(?,?,?)').run(hashed(token),uid,Date.now()+60*86_400_000);
      return token;
    },
    bySession(token){
      if(!token)return undefined;
      return db.prepare('SELECT users.uid,users.email FROM sessions JOIN users USING(uid) WHERE token=? AND expires>?').get(hashed(token),Date.now());
    },
    closeSession:token=>void db.prepare('DELETE FROM sessions WHERE token=?').run(hashed(token)),
  };
  function backup(keep=14){
    const target=join(folder,'backups');
    mkdirSync(target,{recursive:true});
    const file=join(target,'ordo-'+new Date().toISOString().slice(0,10)+'.db');
    if(existsSync(file))return file;
    db.prepare('VACUUM INTO ?').run(file);
    for(const old of readdirSync(target).filter(name=>/^ordo-\d{4}-\d\d-\d\d\.db$/.test(name)).sort().slice(0,-keep))rmSync(join(target,old));
    return file;
  }
  const userByEmail=email=>userRow.get(email.toLowerCase())??(()=>{throw new Refused('not-found','No account uses this email.');})();
  return {get,run,commit,watch,users,userByEmail,backup,close:()=>db.close()};
}
