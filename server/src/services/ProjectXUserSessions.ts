import {connectUserMirror} from './ProjectXUserMirror';
type Hub=Awaited<ReturnType<typeof connectUserMirror>>;
type Input={key:string;owner:string;sourceId:string;version:string;token:string;accounts:number[];providerAuthorized:()=>boolean;observe?:(target:string,args:unknown)=>void};
type Consumer={authorized:()=>boolean;event:(target:string,args:unknown)=>void};
type Entry={input:Input;accountsKey:string;controller:AbortController;consumers:Set<Consumer>;ready:Promise<Hub>;hub?:Hub;stopping:boolean};
const allowed=(fn:()=>boolean)=>{try{return fn()===true;}catch{return false;}};
// One User Hub per canonical provider identity; each authorized browser
// owns its own event buffer and can release without closing other readers.
export class SharedProjectXUserSessions{
 private entries=new Map<string,Entry>();
 constructor(private connect:typeof connectUserMirror=connectUserMirror){}
 private stop(e:Entry){
  if(e.stopping)return;e.stopping=true;e.controller.abort();e.hub?.close();
  // Retain reservation while the old open operation is still settling.
  void e.ready.catch(()=>null).finally(()=>{if(this.entries.get(e.input.key)===e)this.entries.delete(e.input.key);});
 }
 acquire(input:Input,authorized:()=>boolean,event:Consumer['event']){
  if(!allowed(authorized)||!allowed(input.providerAuthorized))return null;
  const accountsKey=JSON.stringify([...input.accounts].sort((a,b)=>a-b));
  let e=this.entries.get(input.key);
  if(e&&(e.stopping||e.input.owner!==input.owner||e.input.sourceId!==input.sourceId||e.input.version!==input.version||e.accountsKey!==accountsKey||!allowed(e.input.providerAuthorized)||e.hub&&!e.hub.isOpen()))return null;
  if(!e){
   if(this.entries.size>=64)return null;
   const entry:Entry={input,accountsKey,controller:new AbortController(),consumers:new Set(),ready:undefined!,stopping:false};
   this.entries.set(input.key,entry);
   entry.ready=Promise.resolve().then(()=>this.connect(input.token,input.accounts,entry.controller.signal,(target,args)=>{
    if(entry.stopping||!allowed(input.providerAuthorized)){this.stop(entry);return;}
    // One internal observer per hub, independent of the number of SSE readers.
    // A persistence failure must never disrupt live account/order display.
    try{entry.input.observe?.(target,args);}catch{console.error('[ProjectX import] Could not record execution wake-up; scheduled sync retained.');}
    for(const c of [...entry.consumers]){
     if(!allowed(c.authorized)){entry.consumers.delete(c);continue;}
     try{c.event(target,args);}catch{entry.consumers.delete(c);}
    }
    if(!entry.consumers.size)this.stop(entry);
   })).then(hub=>{
    entry.hub=hub;
    if(entry.stopping||!allowed(input.providerAuthorized)){hub.close();throw Error('User stream unavailable');}
    return hub;
   }).catch(error=>{this.stop(entry);throw error;});
   e=entry;
  }
  if(e.consumers.size>=64)return null;
  const entry=e,consumer={authorized,event};entry.consumers.add(consumer);
  let released=false;
  const release=()=>{if(released)return;released=true;entry.consumers.delete(consumer);if(!entry.consumers.size)this.stop(entry);};
  return {ready:entry.ready,release};
 }
 close(){for(const e of this.entries.values())this.stop(e);}
}
export const projectXUserSessions=new SharedProjectXUserSessions();
