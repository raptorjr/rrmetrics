// Server-only account hub. The transport is the same tested JSON SignalR
// implementation as diagnostics; only user subscriptions are allowed here.
import {createRequire} from 'node:module';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
const require=createRequire(import.meta.url);
type Hub={invoke:(method:string,args?:number[])=>Promise<void>;close:()=>void;isOpen:()=>boolean};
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
 // Official user hub payload is a single object in the invocation arguments.
 if(!Array.isArray(args)||args.length!==1||!object(args[0]))return null;
 const x=args[0];
 if(!id(x.id)||!id(x.accountId)||!allowed.has(x.accountId)||!id(x.orderId)||!id(x.size)||typeof x.contractId!=='string'||!x.contractId.trim()||x.contractId.length>128||typeof x.creationTimestamp!=='string'||!Number.isFinite(Date.parse(x.creationTimestamp))||!finite(x.price)||(x.side!==0&&x.side!==1)||typeof x.voided!=='boolean'||(x.fillId!=null&&!id(x.fillId)))return null;
 for(const k of ['profitAndLoss','fees','commissions'])if(x[k]!=null&&!finite(x[k]))return null;
 return {id:x.id,accountId:x.accountId,contractId:x.contractId,creationTimestamp:x.creationTimestamp,price:x.price,profitAndLoss:(x.profitAndLoss??null) as number|null,fees:(x.fees??null) as number|null,commissions:(x.commissions??null) as number|null,side:x.side,size:x.size,voided:x.voided,orderId:x.orderId,fillId:(x.fillId??null) as number|null};
}
export function createUserMirrorEvents(accountIds:number[]){
 const allowed=new Set(accountIds),trades=new Map<string,ProjectXTradeLeg>();
 let count=0,lastEventAt:number|null=null,dirty=false,revoked=false,rejectedTrades=0,truncated=false;
 function event(target:string,args:unknown){
  if(target==='GatewayLogout'){revoked=true;return;}
  if(!['GatewayUserAccount','GatewayUserOrder','GatewayUserPosition','GatewayUserTrade'].includes(target))return;
  count++;lastEventAt=Date.now();dirty=true;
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
  const result={count,lastEventAt,dirty,revoked,rejectedTrades,truncated,trades:[...trades.values()]};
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
