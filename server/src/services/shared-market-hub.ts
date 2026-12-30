import {randomUUID} from 'node:crypto';
import type {AlertMarket,LevelTrade} from './level-alert-engine';
import {ObservedMinuteCache,type ObservedMinuteSnapshot} from './observed-minute-cache';

export type MarketScope=Readonly<{owner:string;provider:string;identity:string;sourceId:string}>;
type Tick=Readonly<{ms:number;price:number;volume:number}>;
type Quote=Readonly<{ms:number;price:number;previousClose?:number;bid?:number;ask?:number}>;
export type AdapterEvent=
 | {kind:'data';contractId:string;trades:readonly Tick[];quote?:Quote;referenceQuote?:Quote}
 | {kind:'gap';contractId?:string}
 | {kind:'ended'};
export type MarketNotice=
 | {kind:'data';market:AlertMarket;trades:readonly (LevelTrade & {volume:number})[];quote?:Quote;referenceQuote?:Quote}
 | {kind:'gap';market:AlertMarket}
 | {kind:'ended'};
export interface MarketTransport{
 // Resolve only after the exact requested set is acknowledged. An adapter
 // unable to modify subscriptions must fail explicitly, never silently
 // open a second provider connection.
 setContracts(ids:readonly string[]):Promise<void>;
 close():void;
 // The line itself, whatever it carries. null when the adapter cannot tell.
 health?():LineHealth|null;
 // Ends the stream as if the provider had: every reader reconnects.
 fail?(reason:string):void;
}
export type LineHealth={silentMs:number;answers:boolean;pingMs:number|null};
// What the stream delivered last, and when this process received it.
export type StreamActivity={receivedAt:number|null;observedSinceMs:number;trade:{ms:number;price:number}|null;quote:LatestQuote['quote']|null;line:LineHealth|null};
export interface MarketAdapter{
 readonly provider:string;
 readonly maxContracts:number;
 // Identity and sourceId must be resolved by the authenticated provider
 // integration, never accepted as trusted browser strings.
 authorized(scope:MarketScope):boolean;
 open(scope:MarketScope,signal:AbortSignal,emit:(event:AdapterEvent)=>void):Promise<MarketTransport>;
}
type Consumer={ids:Set<string>;authorized:()=>boolean;notice:(event:MarketNotice)=>void};
type Entry={
 scope:MarketScope;adapter:MarketAdapter;controller:AbortController;
 consumers:Set<Consumer>;transport?:MarketTransport;active:Set<string>;
 epochs:Map<string,{id:string;sequence:number}>;minutes:Map<string,ObservedMinuteCache>;references:Map<string,Quote>;latest:Map<string,Quote>;heard:Map<string,{at:number;trade:{ms:number;price:number}|null}>;accepting:boolean;stopping:boolean;
 tail:Promise<boolean>;
};
export type MarketLease={ready:Promise<boolean>;release:()=>void};
// The newest live quote of the current epoch: what this process last heard
// from the provider stream, never a reference quote or a REST price.
export type LatestQuote={epoch:string;quote:Quote};
export type MarketSnapshotLease=MarketLease & {snapshot:(contractId:string,windowMinutes?:number,selectedMinutes?:ReadonlySet<number>)=>ObservedMinuteSnapshot|null;latest:(contractId:string)=>LatestQuote|null;activity:(contractId:string)=>StreamActivity|null;fail:(reason:string)=>void};
const validId=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=128;
const finiteTick=(t:Tick)=>!!t&&Number.isSafeInteger(t.ms)&&t.ms>=0&&Number.isFinite(t.price)&&Number.isFinite(t.volume)&&t.volume>=0;
const finiteQuote=(q:Quote)=>!!q&&Number.isSafeInteger(q.ms)&&q.ms>=0&&Number.isFinite(q.price)&&(q.previousClose===undefined||Number.isFinite(q.previousClose))&&((q.bid===undefined&&q.ask===undefined)||(typeof q.bid==='number'&&typeof q.ask==='number'&&Number.isFinite(q.bid)&&Number.isFinite(q.ask)&&q.bid>0&&q.ask>=q.bid));
const allowed=(fn:()=>boolean)=>{try{return fn()===true;}catch{return false;}};
const market=(scope:MarketScope,contractId:string):AlertMarket=>({provider:scope.provider,sourceId:scope.sourceId,contractId});

// One process-owned registry, keyed by provider + canonical provider identity.
// An identity already owned by a different local owner/source is rejected.
// No credentials, socket implementation or automatic reconnect in this layer.
export class SharedMarketHub{
 private entries=new Map<string,Entry>();
 constructor(private now=Date.now){}
 private begin(e:Entry,id:string){
  const epoch={id:randomUUID(),sequence:0};
  e.epochs.set(id,epoch);e.minutes.set(id,new ObservedMinuteCache(epoch.id,this.now()));
  return epoch;
 }
 private key(scope:MarketScope){return JSON.stringify([scope.provider,scope.identity]);}
 private desired(e:Entry){return new Set([...e.consumers].flatMap(c=>[...c.ids]));}
 private remove(e:Entry,c:Consumer){
  if(!e.consumers.delete(c))return;
  if(!e.consumers.size)this.stop(e);else if(!e.stopping)this.schedule(e);
 }
 private deliver(e:Entry,c:Consumer,event:MarketNotice){
  if(!e.consumers.has(c))return;
  if(!allowed(c.authorized)){this.remove(e,c);return;}
  try{c.notice(event);}catch{this.remove(e,c);}
 }
 private gap(e:Entry,id:string){
  e.epochs.delete(id);e.minutes.delete(id);e.references.delete(id);e.latest.delete(id);e.heard.delete(id);
  for(const c of [...e.consumers])if(c.ids.has(id))this.deliver(e,c,{kind:'gap',market:market(e.scope,id)});
 }
 private stop(e:Entry){
  if(e.stopping)return;
  e.stopping=true;e.accepting=false;e.controller.abort();e.epochs.clear();e.minutes.clear();e.references.clear();e.latest.clear();e.heard.clear();e.active.clear();
  try{e.transport?.close();}catch{/* Fail closed. */}
  for(const c of [...e.consumers])this.deliver(e,c,{kind:'ended'});
  e.consumers.clear();
  // Keep the identity reserved until an in-flight open/update has settled.
  // Otherwise a rapid stop/start could open overlapping provider sockets.
  void e.tail.then(()=>{if(this.entries.get(this.key(e.scope))===e)this.entries.delete(this.key(e.scope));});
 }
 private authorized(e:Entry){return allowed(()=>e.adapter.authorized(e.scope));}
 private receive(e:Entry,event:AdapterEvent){
  if(e.stopping)return;
  if(!this.authorized(e)||event.kind==='ended'){this.stop(e);return;}
  if(event.kind==='gap'){
   if(event.contractId===undefined){for(const id of e.active)this.gap(e,id);}
   else if(e.active.has(event.contractId))this.gap(e,event.contractId);
   return;
  }
  if(!e.accepting||!e.active.has(event.contractId))return;
  const id=event.contractId;
  if(event.trades.length>10000||!event.trades.every(finiteTick)||(event.quote!==undefined&&!finiteQuote(event.quote))||(event.referenceQuote!==undefined&&(!finiteQuote(event.referenceQuote)||!(event.referenceQuote.previousClose!>0)))){this.gap(e,id);return;}
  if(!event.trades.length&&!event.quote)return;
  const epoch=e.epochs.get(id)??this.begin(e,id);
  const m=market(e.scope,id);
  const trades=event.trades.map(t=>Object.freeze({...t,market:Object.freeze({...m}),epoch:epoch.id,sequence:++epoch.sequence}));
  e.minutes.get(id)?.add(trades,this.now());
  // Keep the last complete previous-close observation at its ORIGINAL
  // timestamp, separate from the latest price. A late reader sees it with
  // its next genuine trade/quote, never as a replayed tick or order price.
  const prior=e.references.get(id);
  let reference=prior;
  for(const q of [event.referenceQuote,event.quote]){
   if(q&&q.previousClose!==undefined&&q.previousClose>0&&(!reference||q.ms>=reference.ms))reference=Object.freeze({...q});
  }
  if(reference)e.references.set(id,reference);
  const newest=e.latest.get(id);
  if(event.quote&&(!newest||event.quote.ms>=newest.ms))e.latest.set(id,Object.freeze({...event.quote}));
  let trade=e.heard.get(id)?.trade??null;
  for(const t of event.trades)if(!trade||t.ms>=trade.ms)trade={ms:t.ms,price:t.price};
  e.heard.set(id,{at:this.now(),trade});
  const notice:MarketNotice=Object.freeze({kind:'data',market:Object.freeze(m),trades:Object.freeze(trades),...(event.quote?{quote:Object.freeze({...event.quote})}:{}),...(reference?{referenceQuote:reference}:{})});
  for(const c of [...e.consumers])if(c.ids.has(id))this.deliver(e,c,notice);
 }
 private schedule(e:Entry):Promise<boolean>{
  const next=e.tail.then(async()=>{
   if(e.stopping)return false;
   for(const c of [...e.consumers])if(!allowed(c.authorized))this.remove(e,c);
   if(e.stopping||!this.authorized(e)){this.stop(e);return false;}
   const ids=this.desired(e);
   if(e.transport&&ids.size===e.active.size&&[...ids].every(id=>e.active.has(id)))return true;
   // Existing exact subscriptions are not changed by the adapter when other
   // contracts join/leave. Keep their data flowing during the per-contract
   // subscribe/unsubscribe calls; never accept a newly added delivery until
   // its acknowledgement, and reset removed delivery continuity.
   for(const id of [...e.active])if(!ids.has(id)){this.gap(e,id);e.active.delete(id);}
   e.accepting=!!e.transport&&e.active.size>0;
   if(e.stopping)return false;
   if(!e.transport){
    const transport=await e.adapter.open(e.scope,e.controller.signal,event=>this.receive(e,event));
    if(e.stopping){transport.close();return false;}
    e.transport=transport;
   }
   if(!this.authorized(e)){this.stop(e);return false;}
   await e.transport.setContracts([...ids].sort());
   if(e.stopping||!this.authorized(e)){this.stop(e);return false;}
   for(const id of ids)if(!e.active.has(id))this.begin(e,id);
   e.active=ids;e.accepting=true;return true;
  }).catch(()=>{this.stop(e);return false;});
  e.tail=next;return next;
 }
 subscribe(scope:MarketScope,adapter:MarketAdapter,ids:readonly string[],authorized:()=>boolean,notice:(event:MarketNotice)=>void):MarketSnapshotLease|null{
  if(!validId(scope.owner)||!validId(scope.provider)||!validId(scope.identity)||!validId(scope.sourceId)||adapter.provider!==scope.provider||
    !Number.isSafeInteger(adapter.maxContracts)||adapter.maxContracts<1||adapter.maxContracts>1000||
    !ids.length||ids.length>adapter.maxContracts||!ids.every(validId)||new Set(ids).size!==ids.length||
    !allowed(authorized)||!allowed(()=>adapter.authorized(scope)))return null;
  const key=this.key(scope);let e=this.entries.get(key);
  if(e&&(e.stopping||e.scope.owner!==scope.owner||e.scope.sourceId!==scope.sourceId||e.adapter!==adapter))return null;
  if(!e){
   if(this.entries.size>=64)return null;
   e={scope:Object.freeze({...scope}),adapter,controller:new AbortController(),consumers:new Set(),active:new Set(),epochs:new Map(),minutes:new Map(),references:new Map(),latest:new Map(),heard:new Map(),accepting:false,stopping:false,tail:Promise.resolve(true)};
   this.entries.set(key,e);
  }
  if(e.consumers.size>=64||new Set([...this.desired(e),...ids]).size>adapter.maxContracts)return null;
  const entry=e,c:Consumer={ids:new Set(ids),authorized,notice};
  entry.consumers.add(c);
  // A fresh lease joining an existing stream cannot inherit its own older
  // baseline, even if no trades occurred while that consumer was detached.
  for(const id of c.ids)if(entry.active.has(id))this.deliver(entry,c,{kind:'gap',market:market(entry.scope,id)});
  return {ready:this.schedule(entry).then(ok=>ok&&entry.consumers.has(c)),release:()=>this.remove(entry,c),snapshot:(id,windowMinutes,selectedMinutes)=>{
   if(entry.stopping||!entry.consumers.has(c)||!c.ids.has(id)||!entry.active.has(id)||!allowed(c.authorized)||!this.authorized(entry))return null;
   return entry.minutes.get(id)?.snapshot(this.now(),windowMinutes,selectedMinutes)??null;
  },latest:id=>{
   if(entry.stopping||!entry.consumers.has(c)||!c.ids.has(id)||!entry.active.has(id)||!allowed(c.authorized)||!this.authorized(entry))return null;
   const quote=entry.latest.get(id),epoch=entry.epochs.get(id);
   return quote&&epoch?{epoch:epoch.id,quote}:null;
  },activity:id=>{
   if(entry.stopping||!entry.consumers.has(c)||!c.ids.has(id)||!entry.active.has(id)||!allowed(c.authorized)||!this.authorized(entry))return null;
   const minutes=entry.minutes.get(id),heard=entry.heard.get(id);if(!minutes)return null;
   return {receivedAt:heard?.at??null,observedSinceMs:minutes.observedSinceMs,trade:heard?.trade??null,quote:entry.latest.get(id)??null,line:entry.transport?.health?.()??null};
  },fail:reason=>{if(!entry.stopping&&entry.consumers.has(c))entry.transport?.fail?.(reason);}};
 }
 // A separately authorized HTTP reader can inspect a currently active exact source.
 // This never acquires or extends a provider lease.
 snapshotFor(scope:MarketScope,id:string){
  const e=this.entries.get(this.key(scope));
  if(!e||e.stopping||e.scope.owner!==scope.owner||e.scope.sourceId!==scope.sourceId||!e.active.has(id)||!this.authorized(e)||![...e.consumers].some(c=>c.ids.has(id)&&allowed(c.authorized)))return null;
  return e.minutes.get(id)?.snapshot(this.now())??null;
 }
 // Call from the owner process's existing session/token lifecycle (including
 // idle feeds), rather than rely on a market tick to notice revocation.
 sweep(){
  for(const e of this.entries.values()){
   if(!this.authorized(e)){this.stop(e);continue;}
   for(const c of [...e.consumers])if(!allowed(c.authorized))this.remove(e,c);
  }
 }
 close(){for(const e of this.entries.values())this.stop(e);}
}
