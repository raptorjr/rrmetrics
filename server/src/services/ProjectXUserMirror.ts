// Server-only account hub. The transport is the same tested JSON SignalR
// implementation as diagnostics; only user subscriptions are allowed here.
import {createRequire} from 'node:module';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
const require=createRequire(import.meta.url);
type Hub={invoke:(method:string,args?:number[])=>Promise<void>;close:()=>void;isOpen:()=>boolean;failureReason?:()=>string|null};
export type OpenUserHub=(token:string,signal:AbortSignal,event:(target:string,args:unknown)=>void)=>Promise<Hub>;
const openDefault:OpenUserHub=(token,signal,event)=>require('../../../client/utils/liveDiagnostics.js').openHub('user',token,signal,event,WebSocket);
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function normalizeMonitorIds(value:unknown):number[]|null|undefined{
 if(value===null)return null;
 if(!Array.isArray(value)||value.length>50||!value.every(id)||new Set(value).size!==value.length)return undefined;
 return [...value].sort((a,b)=>a-b);
}
export function normalizeStreamTrade(args:unknown,allowed:ReadonlySet<number>):ProjectXTradeLeg|null{
 return Array.isArray(args)&&args.length===1?normalizeProjectXTradeLeg(args[0],allowed):null;
}
const USER_EVENT_TYPES={GatewayUserAccount:'account',GatewayUserOrder:'order',GatewayUserPosition:'position',GatewayUserTrade:'trade'} as const;
type UserEventKind=typeof USER_EVENT_TYPES[keyof typeof USER_EVENT_TYPES];
export function createUserMirrorEvents(accountIds:number[]){
 const allowed=new Set(accountIds),trades=new Map<string,ProjectXTradeLeg>();
 let count=0,lastEventAt:number|null=null,lastEventKind:UserEventKind|null=null,dirty=false,revoked=false,rejectedTrades=0,truncated=false;
 const counts={account:0,order:0,position:0,trade:0};
 let unrecognizedCount=0;
 function event(target:string,args:unknown){
  if(target==='GatewayLogout'){revoked=true;return;}
  if(!Object.prototype.hasOwnProperty.call(USER_EVENT_TYPES,target)){unrecognizedCount++;return;}
  const kind=USER_EVENT_TYPES[target as keyof typeof USER_EVENT_TYPES];
  count++;counts[kind]++;lastEventAt=Date.now();lastEventKind=kind;dirty=true;
  if(target==='GatewayUserTrade'){
   const trade=normalizeStreamTrade(args,allowed);
   if(!trade){rejectedTrades++;return;}
   const key=trade.accountId+':'+trade.id;
   // Replace corrections/voids by canonical raw-leg identity. No journal write.
   trades.set(key,trade);
   if(trades.size>1000){trades.delete(trades.keys().next().value!);truncated=true;}
  }
 }
 function drain(){
  const result={count,lastEventAt,dirty,revoked,rejectedTrades,truncated,trades:[...trades.values()],diagnostics:{counts:{...counts},lastEventKind,unrecognizedCount,subscribedAccountCount:allowed.size}};
  dirty=false;trades.clear();return result;
 }
 return {event,drain,revoked:()=>revoked};
}
export async function connectUserMirror(token:string,accountIds:number[],signal:AbortSignal,event:(target:string,args:unknown)=>void,open:OpenUserHub=openDefault){
 if(!token||signal.aborted||normalizeMonitorIds(accountIds)===undefined)throw Error('User stream unavailable.');
 const hub=await open(token,signal,event);
 try{
  await hub.invoke('SubscribeAccounts');
  for(const id of accountIds)for(const method of ['SubscribeOrders','SubscribePositions','SubscribeTrades']){
   if(signal.aborted)throw Error('Cancelled');
   await hub.invoke(method,[id]);
  }
  if(!hub.isOpen()||signal.aborted)throw Error('User stream unavailable.');
  return hub;
 }catch(e){hub.close();throw e;}
}
