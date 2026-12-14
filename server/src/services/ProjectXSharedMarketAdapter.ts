import {createRequire} from 'node:module';
import {openProjectXServerHub,type HubTerminal} from './ProjectXServerHub';
import {liveHubTerminal,liveStreamFailure} from './LiveStreamDiagnostics';
import type {MarketAdapter,MarketScope,MarketNotice} from './shared-market-hub';
const require=createRequire(import.meta.url);
type Tick={ms:number;price:number;volume:number};
type Quote={ms:number;price:number;previousClose?:number};
type Hub={invoke:(method:string,args?:string[])=>Promise<void>;close:()=>void;isOpen:()=>boolean;failureReason?:()=>string|null;terminal?:()=>HubTerminal|null};
type Open=(token:string,signal:AbortSignal,event:(target:string,args:unknown)=>void)=>Promise<Hub>;
const defaultOpen:Open=(token,signal,event)=>openProjectXServerHub('market',token,signal,event);
const decode=require('../../../client/utils/projectxMarketEvents.js').decodeMarketEvent as (target:string,args:unknown,id:string)=>{trades:Tick[];quotes:Quote[];invalidTrades:number};
export type ProjectXMarketEnd={terminal:HubTerminal|null;reason:string};
export function createProjectXMarketAdapter(options:{
 scope:MarketScope;token:string;authorized:()=>boolean;onEnd:(end:ProjectXMarketEnd)=>void;open?:Open;
}):MarketAdapter{
 const authorized=(s:MarketScope)=>s.owner===options.scope.owner&&s.provider==='projectx'&&s.identity===options.scope.identity&&s.sourceId===options.scope.sourceId&&options.authorized();
 return {provider:'projectx',maxContracts:12,authorized,async open(scope,signal,emit){
  if(!authorized(scope)||signal.aborted)throw Error('Market access unavailable');
  let hub:Hub|undefined,closed=false,timer:ReturnType<typeof setInterval>|undefined;
  const current=new Set<string>();
  const close=()=>{if(closed)return;closed=true;clearInterval(timer);hub?.close();signal.removeEventListener('abort',close);};
  const end=(terminal:HubTerminal|null,reason:string)=>{
   if(closed)return;
   // Notify the owning provider lifecycle before stopping consumer leases.
   try{options.onEnd({terminal,reason});}finally{close();emit({kind:'ended'});}
  };
  const fail=(error:unknown)=>end(liveHubTerminal(error)??hub?.terminal?.()??null,liveStreamFailure(error));
  const event=(target:string,args:unknown)=>{
   if(closed||signal.aborted)return;
   if(!authorized(scope)){end(null,'Provider access changed');return;}
   if(target==='GatewayLogout'){end({code:'session-revoked'},'Provider session revoked');return;}
   if(target==='GatewayMarketDataReplaced'){end({code:'market-replaced'},'Market data replaced');return;}
   if(!Array.isArray(args)||typeof args[0]!=='string'||!current.has(args[0])||!['GatewayTrade','GatewayQuote'].includes(target))return;
   const contractId=args[0],d=decode(target,args,contractId);
   if(d.invalidTrades||d.trades.length>10000){end(null,'Market event buffer overflow or invalid trade payload');return;}
   let quote:Quote|undefined,referenceQuote:Quote|undefined;
   for(const q of d.quotes){
    if(!quote||q.ms>=quote.ms)quote=q;
    if(q.previousClose!==undefined&&q.previousClose>0&&(!referenceQuote||q.ms>=referenceQuote.ms))referenceQuote=q;
   }
   if(d.trades.length||quote)emit({kind:'data',contractId,trades:d.trades,...(quote?{quote}:{}),...(referenceQuote?{referenceQuote}:{})});
  };
  try{
   signal.addEventListener('abort',close,{once:true});
   hub=await (options.open??defaultOpen)(options.token,signal,event);
   if(closed||signal.aborted){hub.close();throw Error('Cancelled');}
   if(!hub.isOpen()){end(hub.terminal?.()??null,hub.failureReason?.()??'Provider stream ended');throw Error('Market stream unavailable');}
   timer=setInterval(()=>{
    if(!authorized(scope)){end(null,'Provider access changed');return;}
    if(!hub?.isOpen())end(hub?.terminal?.()??null,hub?.failureReason?.()??'Provider stream ended');
   },200);
   timer.unref?.();
   const activeHub=hub;
   const invoke=async(method:string,id:string)=>{
    if(closed||signal.aborted||!authorized(scope)||!activeHub.isOpen())throw Error('Market subscription unavailable');
    await activeHub.invoke(method,[id]);
   };
   return {close,async setContracts(ids:readonly string[]){
    if(!ids.length||ids.length>12||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id||id.length>128))throw Error('Invalid market subscription');
    try{
     const wanted=new Set(ids);
     // Remove first to respect provider subscription limits even while changing sets.
     for(const id of [...current])if(!wanted.has(id)){
      current.delete(id);
      await invoke('UnsubscribeContractQuotes',id);await invoke('UnsubscribeContractTrades',id);
     }
     for(const id of ids)if(!current.has(id)){
      await invoke('SubscribeContractQuotes',id);await invoke('SubscribeContractTrades',id);
      current.add(id);
     }
     if(closed||signal.aborted||!authorized(scope)||!activeHub.isOpen())throw Error('Market subscription unavailable');
    }catch(error){fail(error);throw error;}
   }};
  }catch(error){fail(error);close();throw error;}
 }};
}
// Keep the existing SSE wire format. No epoch/sequence or private scope IDs
// are exposed to the chart. Overflow or a known gap terminates the consumer
// rather than letting a chart silently bridge lost trades.
export function createProjectXNoticeBuffer(max=10000){
 const pending=new Map<string,{contractId:string;trades:Tick[];quote:Quote|null;referenceQuote?:Quote}>();
 let count=0,overflow=false,gap=false,ended=false,started=false;
 const clear=()=>{pending.clear();count=0;};
 return {notice(n:MarketNotice){
  if(overflow||gap||ended)return;
  if(n.kind==='ended'){ended=true;clear();return;}
  if(n.kind==='gap'){if(started){gap=true;clear();}return;}
  started=true;
  if(count+n.trades.length>max){overflow=true;clear();return;}
  const id=n.market.contractId,item=pending.get(id)??{contractId:id,trades:[],quote:null};
  for(const {ms,price,volume} of n.trades)item.trades.push({ms,price,volume});
  count+=n.trades.length;
  if(n.quote&&(!item.quote||n.quote.ms>=item.quote.ms))item.quote=n.quote;
  if(n.referenceQuote&&(!item.referenceQuote||n.referenceQuote.ms>=item.referenceQuote.ms))item.referenceQuote=n.referenceQuote;
  pending.set(id,item);
 },drain(){const result={events:[...pending.values()],overflow,revoked:false,replaced:false};clear();return result;},
 failed:()=>overflow||gap,ended:()=>ended};
}
