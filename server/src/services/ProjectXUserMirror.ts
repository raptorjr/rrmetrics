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
// Documented GatewayUserOrder payload and OrderStatus enum:
// https://gateway.docs.projectx.com/docs/realtime/
export function normalizeStreamOrder(args:unknown,allowed:ReadonlySet<number>){
 if(!Array.isArray(args)||args.length!==1||!object(args[0]))return null;
 const o=args[0];
 if(!id(o.id)||!id(o.accountId)||!allowed.has(o.accountId)||typeof o.contractId!=='string'||!o.contractId.trim()||o.contractId.length>128||typeof o.updateTimestamp!=='string'||!Number.isFinite(Date.parse(o.updateTimestamp)))return null;
 const updatedAt=Date.parse(o.updateTimestamp);
 if(![1,2,3,4,5,6].includes(o.status as number))return null;
 if([2,3,4,5].includes(o.status as number))return {accountId:o.accountId,id:o.id,contractId:o.contractId,updatedAt,status:o.status as number,order:null};
 if(!id(o.size)||typeof o.type!=='number'||!Number.isInteger(o.type)||o.type<1||o.type>7||typeof o.side!=='number'||![0,1].includes(o.side))return null;
 for(const k of ['limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'])if(o[k]!=null&&!finite(o[k]))return null;
 if(o.fillVolume!=null&&(!Number.isSafeInteger(o.fillVolume)||Number(o.fillVolume)<0||Number(o.fillVolume)>o.size))return null;
 if((o.type===1||o.type===3)&&!finite(o.limitPrice)||(o.type===3||o.type===4)&&!finite(o.stopPrice)||o.type===5&&!finite(o.trailPrice))return null;
 const order={id:o.id,contractId:o.contractId,side:o.side===0?'Buy':'Sell',size:o.size,type:o.type,status:o.status as number,limitPrice:o.limitPrice??null,stopPrice:o.stopPrice??null,trailPrice:o.trailPrice??null,filledPrice:o.filledPrice??null,fillVolume:o.fillVolume??null,updatedAt};
 return {accountId:o.accountId,id:o.id,contractId:o.contractId,updatedAt,status:o.status as number,order};
}
const USER_EVENT_TYPES={GatewayUserAccount:'account',GatewayUserOrder:'order',GatewayUserPosition:'position',GatewayUserTrade:'trade'} as const;
type UserEventKind=typeof USER_EVENT_TYPES[keyof typeof USER_EVENT_TYPES];
export function createUserMirrorEvents(accountIds:number[]){
 const allowed=new Set(accountIds),trades=new Map<string,ProjectXTradeLeg>();
 let count=0,lastEventAt:number|null=null,lastEventKind:UserEventKind|null=null,dirty=false,revoked=false,rejectedTrades=0,truncated=false;
 const counts={account:0,order:0,position:0,trade:0};
 let unrecognizedCount=0,rejectedOrders=0,orderOverflow=false;
 const orders:NonNullable<ReturnType<typeof normalizeStreamOrder>>[]=[];
 function event(target:string,args:unknown){
  if(target==='GatewayLogout'){revoked=true;return;}
  if(!Object.prototype.hasOwnProperty.call(USER_EVENT_TYPES,target)){unrecognizedCount++;return;}
  const kind=USER_EVENT_TYPES[target as keyof typeof USER_EVENT_TYPES];
  count++;counts[kind]++;lastEventAt=Date.now();lastEventKind=kind;dirty=true;
  if(target==='GatewayUserOrder'){
   const order=normalizeStreamOrder(args,allowed);
   if(!order){rejectedOrders++;return;}
   if(orders.length>=1000){orderOverflow=true;return;}
   orders.push(order);
  }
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
  const result={count,lastEventAt,dirty,revoked,rejectedTrades,truncated,trades:[...trades.values()],orders:[...orders],orderOverflow,rejectedOrders,diagnostics:{counts:{...counts},lastEventKind,unrecognizedCount,subscribedAccountCount:allowed.size}};
  dirty=false;trades.clear();orders.length=0;orderOverflow=false;return result;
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
