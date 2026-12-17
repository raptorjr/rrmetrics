// Server-only account hub. The transport is the same tested JSON SignalR
// implementation as diagnostics; only user subscriptions are allowed here.
import {openProjectXServerHub,type HubTerminal} from './ProjectXServerHub';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
type Hub={invoke:(method:string,args?:number[])=>Promise<void>;close:()=>void;isOpen:()=>boolean;failureReason?:()=>string|null;terminal?:()=>HubTerminal|null};
export type OpenUserHub=(token:string,signal:AbortSignal,event:(target:string,args:unknown)=>void)=>Promise<Hub>;
const openDefault:OpenUserHub=(token,signal,event)=>openProjectXServerHub('user',token,signal,event);
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function normalizeMonitorIds(value:unknown):number[]|null|undefined{
 if(value===null)return null;
 if(!Array.isArray(value)||value.length>50||!value.every(id)||new Set(value).size!==value.length)return undefined;
 return [...value].sort((a,b)=>a-b);
}
export function normalizeStreamTrade(args:unknown,allowed:ReadonlySet<number>):ProjectXTradeLeg|null{
 if(!Array.isArray(args)||args.length!==1||!object(args[0]))return null;
 const outer=args[0],fields=['id','accountId','contractId','creationTimestamp','price','profitAndLoss','fees','commissions','side','size','voided','orderId','fillId'];
 if(!Object.hasOwn(outer,'data'))return normalizeProjectXTradeLeg(outer,allowed);
 // The User Hub uses a single data envelope for other event types.
 // Accept only the unambiguous equivalent trade envelope; all canonical
 // identity and scope checks still run on the inner row.
 if(!object(outer.data)||fields.some(k=>Object.hasOwn(outer,k))||['order','payload','result'].some(k=>Object.hasOwn(outer,k))||['data','order','payload','result'].some(k=>Object.hasOwn(outer.data as object,k)))return null;
 return normalizeProjectXTradeLeg(outer.data,allowed);
}
// Documented GatewayUserOrder payload and OrderStatus enum:
// https://gateway.docs.projectx.com/docs/realtime/
// Fixed vocabulary only: do not relay arbitrary property names or values.
const ORDER_FIELDS=['id','accountId','contractId','symbolId','creationTimestamp','updateTimestamp','status','type','side','size','limitPrice','stopPrice','trailPrice','filledPrice','fillVolume','parentOrderId','linkedOrderId'] as const;
const ORDER_WRAPPERS=['data','order','payload','result'] as const;
// Actual Practice User Hub traffic uses one argument containing {data: order, ...}.
// Accept exactly that one-level envelope as well as the documented bare order.
// Reject mixed/ambiguous representations; never copy outer metadata into orders.
function streamOrderRow(args:unknown):Record<string,unknown>|null{
 if(!Array.isArray(args)||args.length!==1||!object(args[0]))return null;
 const outer=args[0];
 if(!Object.prototype.hasOwnProperty.call(outer,'data'))return outer;
 if(!object(outer.data)||ORDER_FIELDS.some(k=>Object.prototype.hasOwnProperty.call(outer,k))
   ||ORDER_WRAPPERS.some(k=>k!=='data'&&Object.prototype.hasOwnProperty.call(outer,k))
   ||ORDER_WRAPPERS.some(k=>Object.prototype.hasOwnProperty.call(outer.data,k)))return null;
 return outer.data;
}
const fieldKind=(v:unknown)=>v===undefined?'missing':v===null?'null':Array.isArray(v)?'array':typeof v==='object'?'object':typeof v==='number'?'number':typeof v==='string'?'string':typeof v==='boolean'?'boolean':'other';
function inspectOrderRejection(args:unknown,allowed:ReadonlySet<number>){
 const shape=(v:unknown)=>{
  if(!object(v))return {kind:fieldKind(v)};
  return {kind:'object',fields:Object.fromEntries(ORDER_FIELDS.map(k=>[k,fieldKind(v[k])])),wrappers:Object.fromEntries(ORDER_WRAPPERS.map(k=>[k,fieldKind(v[k])])),unknownFieldCount:Object.keys(v).filter(k=>!(ORDER_FIELDS as readonly string[]).includes(k)&&!(ORDER_WRAPPERS as readonly string[]).includes(k)).length};
 };
 const outer=Array.isArray(args)&&args.length===1&&object(args[0])?args[0]:null;
 const row=streamOrderRow(args);
 const reasons:string[]=[];
 if(!row)reasons.push(outer?'ambiguousEnvelope':'argumentShape');
 else{
  if(!id(row.id))reasons.push('id');
  if(!id(row.accountId))reasons.push('accountId');
  else if(!allowed.has(row.accountId))reasons.push('accountScope');
  if(typeof row.contractId!=='string'||!row.contractId.trim()||row.contractId.length>128)reasons.push('contractId');
  if(typeof row.updateTimestamp!=='string'||!Number.isFinite(Date.parse(row.updateTimestamp)))reasons.push('updateTimestamp');
  if(![1,2,3,4,5,6,7,8].includes(row.status as number))reasons.push('status');
  if(![2,3,4,5].includes(row.status as number)){
   if(!id(row.size))reasons.push('size');
   if(typeof row.type!=='number'||!Number.isInteger(row.type)||row.type<1||row.type>7)reasons.push('type');
   if(typeof row.side!=='number'||![0,1].includes(row.side))reasons.push('side');
   for(const k of ['limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'])if(row[k]!=null&&!finite(row[k]))reasons.push(k);
   for(const k of ['parentOrderId','linkedOrderId'])if(row[k]!=null&&!id(row[k]))reasons.push(k);
   if(row.fillVolume!=null&&(!Number.isSafeInteger(row.fillVolume)||Number(row.fillVolume)<0||id(row.size)&&Number(row.fillVolume)>row.size))reasons.push('fillVolumeRange');
   if((row.type===1||row.type===3)&&!finite(row.limitPrice)||(row.type===3||row.type===4)&&!finite(row.stopPrice)||row.type===5&&!finite(row.trailPrice))reasons.push('requiredPrice');
  }
 }
 return {reasons,...(row&&typeof row.status==='number'&&[1,2,3,4,5,6,7,8].includes(row.status)?{orderStatus:row.status}:{}),...(row&&typeof row.type==='number'&&[1,2,3,4,5,6,7].includes(row.type)?{orderType:row.type}:{}),argumentKind:fieldKind(args),argumentCount:Array.isArray(args)?args.length:null,arguments:Array.isArray(args)?args.slice(0,4).map(shape):[shape(args)],nested:outer?Object.fromEntries(ORDER_WRAPPERS.filter(k=>object(outer[k])).map(k=>[k,shape(outer[k])])):{}};
}
// An unpriced suspended native child is expected before its parent fills.
 // It is not a working exit and must never gain an invented price.
function unpricedNativeSuspension(o:Record<string,unknown>){
 return o.status===8&&(o.type===1||o.type===4)&&id(o.parentOrderId)&&o.parentOrderId!==o.id&&id(o.size)&&o.fillVolume===0&&o.limitPrice==null&&o.stopPrice==null&&(o.linkedOrderId==null||id(o.linkedOrderId)&&o.linkedOrderId!==o.id);
}
export function normalizeStreamOrder(args:unknown,allowed:ReadonlySet<number>){
 const o=streamOrderRow(args);
 if(!o||!id(o.id)||!id(o.accountId)||!allowed.has(o.accountId)||typeof o.contractId!=='string'||!o.contractId.trim()||o.contractId.length>128||typeof o.updateTimestamp!=='string'||!Number.isFinite(Date.parse(o.updateTimestamp)))return null;
 const updatedAt=Date.parse(o.updateTimestamp);
 if(![1,2,3,4,5,6,7,8].includes(o.status as number))return null;
 if([2,3,4,5].includes(o.status as number)){
  // Terminal status alone suffices to remove a chart order, but not to
  // establish an unfilled cancellation. Preserve optional explicit facts.
  const complete=id(o.size)&&typeof o.type==='number'&&Number.isInteger(o.type)&&o.type>=1&&o.type<=7&&typeof o.side==='number'&&[0,1].includes(o.side)&&Number.isSafeInteger(o.fillVolume)&&Number(o.fillVolume)>=0&&Number(o.fillVolume)<=o.size&&['limitPrice','stopPrice','trailPrice','filledPrice'].every(k=>o[k]==null||finite(o[k]))&&['parentOrderId','linkedOrderId'].every(k=>o[k]==null||id(o[k]))&&(![1,3].includes(o.type)||finite(o.limitPrice))&&(![3,4].includes(o.type)||finite(o.stopPrice));
  const terminalDetails=complete?{type:o.type,side:o.side===0?'Buy':'Sell',size:o.size,fillVolume:o.fillVolume,limitPrice:o.limitPrice??null,stopPrice:o.stopPrice??null,...(o.parentOrderId!==undefined?{parentOrderId:o.parentOrderId}:{}),...(o.linkedOrderId!==undefined?{linkedOrderId:o.linkedOrderId}:{}),...(o.filledPrice!==undefined?{filledPrice:o.filledPrice}:{}),...(o.trailPrice!==undefined?{trailPrice:o.trailPrice}:{})}:undefined;
  return {accountId:o.accountId,id:o.id,contractId:o.contractId,updatedAt,status:o.status as number,order:null,...(terminalDetails?{terminalDetails}:{})};
 }
 if(!id(o.size)||typeof o.type!=='number'||!Number.isInteger(o.type)||o.type<1||o.type>7||typeof o.side!=='number'||![0,1].includes(o.side))return null;
 for(const k of ['limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'])if(o[k]!=null&&!finite(o[k]))return null;
 for(const k of ['parentOrderId','linkedOrderId'])if(o[k]!=null&&!id(o[k]))return null;
 if(o.fillVolume!=null&&(!Number.isSafeInteger(o.fillVolume)||Number(o.fillVolume)<0||Number(o.fillVolume)>o.size))return null;
 if(!unpricedNativeSuspension(o)&&((o.type===1||o.type===3)&&!finite(o.limitPrice)||(o.type===3||o.type===4)&&!finite(o.stopPrice)||o.type===5&&!finite(o.trailPrice)))return null;
 const order={id:o.id,contractId:o.contractId,side:o.side===0?'Buy':'Sell',size:o.size,type:o.type,status:o.status as number,limitPrice:o.limitPrice??null,stopPrice:o.stopPrice??null,trailPrice:o.trailPrice??null,filledPrice:o.filledPrice??null,fillVolume:o.fillVolume??null,...(o.parentOrderId!==undefined?{parentOrderId:o.parentOrderId}:{}),...(o.linkedOrderId!==undefined?{linkedOrderId:o.linkedOrderId}:{}),updatedAt};
 return {accountId:o.accountId,id:o.id,contractId:o.contractId,updatedAt,status:o.status as number,order};
}
// Position payloads use creationTimestamp, not an update sequence. Preserve
// receive order within a stream generation; explicit size zero is a removal
// only for the exact position identity. Do not infer closure from trade events.
export function normalizeStreamPosition(args:unknown,allowed:ReadonlySet<number>){
 const fields=['id','accountId','contractId','creationTimestamp','type','size','averagePrice'];
 if(!Array.isArray(args)||args.length!==1||!object(args[0]))return null;
 const outer=args[0];
 let p=outer;
 if(Object.prototype.hasOwnProperty.call(outer,'data')){
  if(!object(outer.data)||fields.some(k=>Object.prototype.hasOwnProperty.call(outer,k))||ORDER_WRAPPERS.some(k=>k!=='data'&&Object.prototype.hasOwnProperty.call(outer,k))||ORDER_WRAPPERS.some(k=>Object.prototype.hasOwnProperty.call(outer.data,k)))return null;
  p=outer.data;
 }
 if(!id(p.id)||!id(p.accountId)||!allowed.has(p.accountId)||typeof p.contractId!=='string'||!p.contractId.trim()||p.contractId.length>128||typeof p.creationTimestamp!=='string'||!Number.isFinite(Date.parse(p.creationTimestamp))||typeof p.size!=='number'||!Number.isSafeInteger(p.size)||p.size<0)return null;
 const createdAt=Date.parse(p.creationTimestamp);
 if(p.size===0)return {accountId:p.accountId,id:p.id,contractId:p.contractId,createdAt,position:null};
 if(![1,2].includes(p.type as number)||!finite(p.averagePrice)||p.averagePrice<=0)return null;
 return {accountId:p.accountId,id:p.id,contractId:p.contractId,createdAt,position:{id:p.id,contractId:p.contractId,side:p.type===1?'Long':'Short',size:p.size,averagePrice:p.averagePrice}};
}
const USER_EVENT_TYPES={GatewayUserAccount:'account',GatewayUserOrder:'order',GatewayUserPosition:'position',GatewayUserTrade:'trade'} as const;
type UserEventKind=typeof USER_EVENT_TYPES[keyof typeof USER_EVENT_TYPES];
export function createUserMirrorEvents(accountIds:number[]){
 const allowed=new Set(accountIds),trades=new Map<string,ProjectXTradeLeg>();
 let count=0,lastEventAt:number|null=null,lastEventKind:UserEventKind|null=null,dirty=false,revoked=false,rejectedTrades=0,truncated=false;
 const counts={account:0,order:0,position:0,trade:0};
 let unrecognizedCount=0,rejectedOrders=0,orderOverflow=false;
 const orders:NonNullable<ReturnType<typeof normalizeStreamOrder>>[]=[];
 const positions:NonNullable<ReturnType<typeof normalizeStreamPosition>>[]=[];
 let positionOverflow=false,rejectedPositions=0;
 const orderRejectionSamples:ReturnType<typeof inspectOrderRejection>[]=[];
 function event(target:string,args:unknown){
  if(target==='GatewayLogout'){revoked=true;trades.clear();orders.length=0;positions.length=0;dirty=false;return;}
  if(revoked)return;
  if(!Object.prototype.hasOwnProperty.call(USER_EVENT_TYPES,target)){unrecognizedCount++;return;}
  const kind=USER_EVENT_TYPES[target as keyof typeof USER_EVENT_TYPES];
  count++;counts[kind]++;lastEventAt=Date.now();lastEventKind=kind;dirty=true;
  if(target==='GatewayUserOrder'){
   const order=normalizeStreamOrder(args,allowed);
   if(!order){rejectedOrders++;orderRejectionSamples.push(inspectOrderRejection(args,allowed));if(orderRejectionSamples.length>3)orderRejectionSamples.shift();return;}
   if(orders.length>=1000){orderOverflow=true;return;}
   orders.push(order);
  }
  if(target==='GatewayUserPosition'){
   const position=normalizeStreamPosition(args,allowed);
   if(!position){rejectedPositions++;return;}
   if(positions.length>=1000){positionOverflow=true;return;}
   positions.push(position);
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
  const result={count,lastEventAt,dirty,revoked,rejectedTrades,truncated,trades:[...trades.values()],orders:[...orders],orderOverflow,rejectedOrders,positions:[...positions],positionOverflow,rejectedPositions,orderRejectionSamples:[...orderRejectionSamples],diagnostics:{counts:{...counts},lastEventKind,unrecognizedCount,subscribedAccountCount:allowed.size}};
  dirty=false;trades.clear();orders.length=0;orderOverflow=false;positions.length=0;positionOverflow=false;return result;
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

/** Retain a wake arriving before the consumer waits; coalesce event bursts. */
export function createUserRelayWake(signal:AbortSignal){
 let pending=false,waiting:(()=>void)|null=null;
 const notify=()=>{if(signal.aborted)return;if(waiting)waiting();else pending=true;};
 const wait=(ms:number):Promise<void>=>{
  if(signal.aborted||pending){pending=false;return Promise.resolve();}
  if(waiting)throw Error('Concurrent relay wait');
  return new Promise(resolve=>{
   let timer:ReturnType<typeof setTimeout>;
   const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);waiting=null;resolve();};
   waiting=done;timer=setTimeout(done,ms);
   signal.addEventListener('abort',done,{once:true});
   if(signal.aborted)done();
  });
 };
 return {notify,wait};
}
