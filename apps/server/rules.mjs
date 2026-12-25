// Runs firebase/firestore.rules on the shop's own server, so both versions of ORDO share one set of permissions.
export class Time{
  constructor(ms){this.ms=ms;}
}
class Duration{constructor(ms){this.ms=ms;}}
class Path{constructor(text){this.text=text;}}
class Keys extends Array{}
class Denied extends Error{}
const fail=message=>{throw new Denied(message);};

export function same(a,b){
  if(a===b)return true;
  if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return false;
  if(a instanceof Time||b instanceof Time)return a instanceof Time&&b instanceof Time&&a.ms===b.ms;
  if(a instanceof Path||b instanceof Path)return a.text===b.text;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,i)=>same(value,b[i]));
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&same(a[key],b[key]));
}

function tokenize(source){
  const out=[];
  const pattern=/\s+|\/\/[^\n]*|(?<string>'(?:\\.|[^'\\])*')|(?<number>\d+(?:\.\d+)?)|(?<name>[A-Za-z_]\w*)|(?<op>&&|\|\||==|!=|<=|>=|=\*\*|\$\(|[-+*/%<>!?:()[\]{}.,;=])/gy;
  while(pattern.lastIndex<source.length){
    const at=pattern.lastIndex,match=pattern.exec(source);
    if(!match)throw Error('Rules: unexpected text near '+source.slice(at,at+40));
    const [kind,text]=Object.entries(match.groups).find(([,value])=>value!==undefined)??[];
    if(kind)out.push({kind,text,at,end:pattern.lastIndex});
  }
  return out;
}

export function compileRules(source){
  const tokens=tokenize(source);
  let i=0;
  const peek=(text,ahead=0)=>tokens[i+ahead]?.text===text&&tokens[i+ahead].kind!=='string';
  const take=text=>peek(text)&&!!++i;
  const need=text=>{if(!take(text))throw Error('Rules: expected '+text+' near '+source.slice(tokens[i]?.at,tokens[i]?.at+40));};
  const name=()=>{const token=tokens[i++];if(token?.kind!=='name')throw Error('Rules: expected a name near '+source.slice(token?.at,token?.at+40));return token.text;};

  // Every expression becomes a function of the current scope.
  const expression=()=>{
    const test=or();
    if(!take('?'))return test;
    const yes=expression();need(':');const no=expression();
    return s=>truth(test(s))?yes(s):no(s);
  };
  const truth=value=>typeof value==='boolean'?value:fail('A condition was not true or false.');
  // One side may be unknown when the other already settles the answer.
  const settle=(left,right,decisive)=>s=>{
    let problem;
    try{if(truth(left(s))===decisive)return decisive;}catch(error){if(!(error instanceof Denied))throw error;problem=error;}
    const other=truth(right(s));
    if(other===decisive||!problem)return other;
    throw problem;
  };
  const or=()=>{let left=and();while(take('||'))left=settle(left,and(),true);return left;};
  const and=()=>{let left=compare();while(take('&&'))left=settle(left,compare(),false);return left;};
  const order=(a,b)=>{
    const [x,y]=[a,b].map(value=>value instanceof Time||value instanceof Duration?value.ms:value);
    if(typeof x!==typeof y||!['number','string'].includes(typeof x)||(a instanceof Time)!==(b instanceof Time))fail('These values cannot be compared.');
    return x<y?-1:x>y?1:0;
  };
  const kinds={string:v=>typeof v==='string',bool:v=>typeof v==='boolean',int:v=>Number.isInteger(v),number:v=>typeof v==='number',
    list:v=>Array.isArray(v),timestamp:v=>v instanceof Time,map:v=>!!v&&Object.getPrototypeOf(v)===Object.prototype};
  const compare=()=>{
    const left=sum();
    if(take('=='))return pair(left,sum(),same);
    if(take('!='))return pair(left,sum(),(a,b)=>!same(a,b));
    if(take('<='))return pair(left,sum(),(a,b)=>order(a,b)<=0);
    if(take('>='))return pair(left,sum(),(a,b)=>order(a,b)>=0);
    if(take('<'))return pair(left,sum(),(a,b)=>order(a,b)<0);
    if(take('>'))return pair(left,sum(),(a,b)=>order(a,b)>0);
    if(take('in'))return pair(left,sum(),(a,b)=>Array.isArray(b)?b.some(value=>same(value,a)):b&&typeof b==='object'?Object.hasOwn(b,a):fail('in needs a list or a map.'));
    if(take('is')){const kind=kinds[name()];return s=>kind(left(s));}
    return left;
  };
  const pair=(left,right,work)=>s=>work(left(s),right(s));
  const math=(a,b,work)=>typeof a==='number'&&typeof b==='number'?work(a,b):fail('Numbers were expected.');
  const plus=(a,b)=>a instanceof Time&&b instanceof Duration?new Time(a.ms+b.ms):typeof a==='string'&&typeof b==='string'?a+b:math(a,b,(x,y)=>x+y);
  const minus=(a,b)=>a instanceof Time&&b instanceof Duration?new Time(a.ms-b.ms):math(a,b,(x,y)=>x-y);
  const divide=(x,y)=>y===0?fail('Division by zero.'):Number.isInteger(x)&&Number.isInteger(y)?Math.trunc(x/y):x/y;
  const sum=()=>{
    let left=product();
    for(;;)if(take('+'))left=pair(left,product(),plus);else if(take('-'))left=pair(left,product(),minus);else return left;
  };
  const product=()=>{
    let left=unary();
    for(;;){
      if(take('*'))left=pair(left,unary(),(a,b)=>math(a,b,(x,y)=>x*y));
      else if(take('/'))left=pair(left,unary(),(a,b)=>math(a,b,divide));
      else if(take('%'))left=pair(left,unary(),(a,b)=>math(a,b,(x,y)=>x%y));
      else return left;
    }
  };
  const unary=()=>{
    if(take('!')){const value=unary();return s=>!truth(value(s));}
    if(take('-')){const value=unary();return s=>math(0,value(s),(x,y)=>x-y);}
    return postfix();
  };
  const args=()=>{
    const list=[];
    if(take(')'))return list;
    do list.push(expression());while(take(','));
    need(')');
    return list;
  };
  const postfix=()=>{
    let value=primary();
    for(;;){
      if(take('.')){
        const base=value,key=name();
        if(take('(')){const list=args();value=s=>method(base(s),key,list.map(arg=>arg(s)));}
        else value=s=>member(base(s),key);
      }else if(take('[')){
        const base=value,index=expression();need(']');
        value=s=>{
          const target=base(s),key=index(s);
          if(Array.isArray(target))return Number.isInteger(key)&&key>=0&&key<target.length?target[key]:fail('No such entry.');
          return member(target,key);
        };
      }else return value;
    }
  };
  const member=(target,key)=>target&&typeof target==='object'&&Object.hasOwn(target,key)?target[key]:fail('Missing '+key+'.');
  const primary=()=>{
    const token=tokens[i++];
    if(token.kind==='string'){const text=token.text.slice(1,-1).replace(/\\(.)/g,'$1');return ()=>text;}
    if(token.kind==='number'){const number=Number(token.text);return ()=>number;}
    if(token.text==='('){const value=expression();need(')');return value;}
    if(token.text==='['){
      const list=[];
      if(!take(']')){do list.push(expression());while(take(','));need(']');}
      return s=>list.map(value=>value(s));
    }
    if(token.text==='{'){
      const entries=[];
      if(!take('}')){do{const key=tokens[i++];need(':');entries.push([key.kind==='string'?key.text.slice(1,-1):key.text,expression()]);}while(take(','));need('}');}
      return s=>Object.fromEntries(entries.map(([key,value])=>[key,value(s)]));
    }
    if(token.text==='/'){
      // A document path. It ends where the next piece does not start with a slash.
      const parts=[];
      do{
        if(take('$(')){const value=expression();need(')');parts.push(value);}
        else{const word=name();parts.push(()=>word);}
      }while(take('/'));
      return s=>new Path(parts.map(part=>part(s)).join('/'));
    }
    if(token.kind!=='name')throw Error('Rules: unexpected '+token.text+' near '+source.slice(token.at,token.at+40));
    if(token.text==='true')return ()=>true;
    if(token.text==='false')return ()=>false;
    if(token.text==='null')return ()=>null;
    if(token.text==='duration'&&take('.')){need('value');need('(');const [count,unit]=args();return s=>new Duration(count(s)*{s:1000,m:60000,h:3600000,d:86400000}[unit(s)]);}
    if(take('(')){const list=args(),called=token.text;return s=>s.call(called,list.map(arg=>arg(s)));}
    const wanted=token.text;
    return s=>s.read(wanted);
  };
  function method(target,key,given){
    if(typeof target==='string')switch(key){
      case 'size':return target.length;
      case 'lower':return target.toLowerCase();
      case 'matches':return new RegExp('^(?:'+given[0]+')$','su').test(target);
      case 'replace':return target.replace(new RegExp(given[0],'gu'),given[1]);
    }
    if(Array.isArray(target))switch(key){
      case 'size':return target.length;
      case 'hasOnly':return target.every(value=>given[0].some(other=>same(value,other)));
      case 'hasAny':return target.some(value=>given[0].some(other=>same(value,other)));
      case 'hasAll':return given[0].every(value=>target.some(other=>same(value,other)));
    }
    if(target&&Object.getPrototypeOf(target)===Object.prototype)switch(key){
      case 'size':return Object.keys(target).length;
      case 'keys':return Keys.from(Object.keys(target));
      case 'get':return Object.hasOwn(target,given[0])?target[given[0]]:given[1];
      case 'diff':return {changed:Keys.from([...new Set([...Object.keys(target),...Object.keys(given[0])])].filter(field=>!same(target[field]??undefined,given[0][field]??undefined)))};
      case 'affectedKeys':return target.changed??fail('affectedKeys needs a diff.');
    }
    return fail(key+' is not available here.');
  }

  function block(){
    const node={functions:{},matches:[],allows:[]};
    while(!take('}')){
      if(take('function')){
        const called=name();need('(');
        const params=[];
        if(!take(')')){do params.push(name());while(take(','));need(')');}
        need('{');
        const lets=[];
        while(take('let')){const variable=name();need('=');lets.push([variable,expression()]);take(';');}
        need('return');const body=expression();take(';');need('}');
        node.functions[called]={params,lets,body};
      }else if(take('match'))node.matches.push(match());
      else{
        need('allow');
        const actions=[];
        do actions.push(name());while(take(','));
        if(take(':')){need('if');node.allows.push({actions,test:expression()});}else node.allows.push({actions,test:()=>true});
        take(';');
      }
    }
    return node;
  }
  function match(){
    const parts=[];
    while(take('/')){
      if(take('{')){const variable=name(),rest=take('=**');need('}');parts.push({variable,rest});}
      else parts.push({text:name()});
    }
    need('{');
    return {parts,...block()};
  }
  need('rules_version');need('=');i++;take(';');
  need('service');need('cloud');need('.');need('firestore');need('{');
  const root=block();

  function* routes(node,segments,vars,functions){
    const scope={...functions};
    for(const [called,body] of Object.entries(node.functions))scope[called]=body;
    for(const inner of node.matches){
      const found={...vars};
      let n=0,ok=true;
      for(const part of inner.parts){
        if(part.rest){found[part.variable]=segments.slice(n).join('/');n=segments.length;break;}
        const segment=segments[n++];
        if(segment===undefined||(part.text!==undefined&&part.text!==segment)){ok=false;break;}
        if(part.variable)found[part.variable]=segment;
      }
      if(!ok)continue;
      if(n===segments.length)yield {allows:inner.allows,vars:found,functions:{...scope,...inner.functions}};
      yield* routes(inner,segments.slice(n),found,scope);
    }
  }

  // before and after read documents by path: "businesses/shop/sales/1" gives its fields, or undefined.
  return function allowed({action,path,uid,time,before,after,resource,next,onResource}){
    const prefix='databases/(default)/documents/';
    const request={auth:uid?{uid}:null,time:new Time(time),...(next?{resource:{data:next}}:{})};
    const locate=value=>value instanceof Path&&value.text.startsWith(prefix)?value.text.slice(prefix.length):fail('A document path was expected.');
    const built={
      get:path=>{const data=before(locate(path));return data?{data}:fail('Missing document.');},
      getAfter:path=>{const data=after(locate(path));return data?{data}:fail('Missing document.');},
      exists:path=>before(locate(path))!==undefined,
      existsAfter:path=>after(locate(path))!==undefined,
      int:value=>Number.isFinite(Number(value))?Math.trunc(Number(value)):fail('Not a number.'),
    };
    for(const route of routes(root,(prefix+path).split('/'),{},{})){
      const memo=new Map();
      const global={
        read(key){
          if(key==='request')return request;
          if(key==='resource'){onResource?.();return resource?{data:resource}:null;}
          return Object.hasOwn(route.vars,key)?route.vars[key]:fail('Unknown '+key+'.');
        },
        call(called,given){
          const custom=route.functions[called];
          if(!custom)return (built[called]??fail('Unknown function '+called+'.'))(...given);
          if(!custom.params.length&&memo.has(called))return memo.get(called);
          const values={};
          custom.params.forEach((param,n)=>{values[param]=given[n];});
          const local={read:key=>Object.hasOwn(values,key)?values[key]:global.read(key),call:global.call};
          // Like Firestore, a let is worked out when it is first used.
          const pending=new Map(custom.lets);
          const scope={call:local.call,read(key){
            if(pending.has(key)){const work=pending.get(key);pending.delete(key);try{values[key]=work(scope);}catch(error){pending.set(key,work);throw error;}}
            return local.read(key);
          }};
          const result=custom.body(scope);
          if(!custom.params.length)memo.set(called,result);
          return result;
        },
      };
      for(const rule of route.allows){
        if(!rule.actions.some(kind=>kind===action||(kind==='read'&&(action==='get'||action==='list'))||(kind==='write'&&['create','update','delete'].includes(action))))continue;
        try{if(rule.test(global)===true)return true;}catch(error){if(!(error instanceof Denied))throw error;}
      }
    }
    return false;
  };
}
