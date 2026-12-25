// The one connection between the app and the shop's own server.
export type Answer={status:number;body:any};
export type Link={
  call(route:string,body:unknown,token?:string):Promise<Answer>;
  stream(token:string|undefined,receive:(message:any)=>void,signal:AbortSignal):Promise<void>;
};
export class ServerError extends Error{
  code:string;
  constructor(code:string,message=code){super(message);this.code=code;}
}
const offline=()=>new ServerError('unavailable','Connection lost. Reconnect and retry.');
const web:Link={
  async call(route,body,token){
    let reply;
    try{
      reply=await fetch('/api/'+route,{method:'POST',signal:AbortSignal.timeout(20000),
        headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
    }catch{throw offline();}
    if(reply.status===502||reply.status===503||reply.status===530)throw offline();
    return {status:reply.status,body:await reply.json().catch(()=>({}))};
  },
  async stream(token,receive,signal){
    const reply=await fetch('/api/db/stream',{method:'POST',signal,headers:token?{Authorization:'Bearer '+token}:{}});
    if(!reply.ok||!reply.body)throw offline();
    const reader=reply.body.pipeThrough(new TextDecoderStream()).getReader();
    let text='';
    for(;;){
      // The server writes every 15 seconds, so a longer silence means the line is dead.
      let timer:ReturnType<typeof setTimeout>|undefined;
      const part=await Promise.race([reader.read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(offline()),35000);})]).finally(()=>clearTimeout(timer));
      if(part.done)return;
      text+=part.value;
      const lines=text.split('\n');
      text=lines.pop()!;
      for(const line of lines)if(line)receive(JSON.parse(line));
    }
  },
};
let current=web;
export const link=()=>current;
export const useLink=(next:Link)=>{current=next;};
export async function ask(route:string,body:unknown,token?:string){
  const reply=await current.call(route,body,token);
  if(reply.status!==200)throw new ServerError(reply.body.code??'internal',reply.body.error);
  return reply.body;
}
