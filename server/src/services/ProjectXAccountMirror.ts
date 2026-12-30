// Read-only REST mirror. No login, session validation/renewal, market data,
// order mutations or journal writes. Provider snapshots are not execution history.
import {mirrorProjectXFetch,ProjectXBudgetError} from './ProjectXRequestBudget';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
import {projectLiveHistory} from './ProjectXLiveHistory';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
const BASE='https://api.topstepx.com/api/';
type Route='Account/search'|'Position/searchOpen'|'Order/searchOpen'|'Order/v2/query'|'Trade/search'|'Contract/available'|'History/retrieveBars';
type Row=Record<string,unknown>;
type MirrorPosition={id:number;contractId:string;side:string;size:number;averagePrice:number};
/** One account's positions and orders. `carried`: kept from an earlier read (AccountReadPlan). */
export type MirrorAccountRow={accountId:number;positions:MirrorPosition[]|null;orders:Row[]|null;orderCoverage?:string;receivedAt:number|null;error:string|null;carried?:boolean};
export class MirrorError extends Error {
 constructor(public readonly status:401|429|502, message:string,public readonly endpoint?:Route,public readonly retryAfterMs?:number,public readonly providerStatus?:401|403){super(message);}
}
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const text=(v:unknown,max=200):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const invalid=()=>new MirrorError(502,'Invalid provider snapshot.');
/** No single provider request of a read takes longer than this. */
export const MIRROR_REQUEST_TIMEOUT_MS=10_000;
export function validMirrorTokenExpiry(expiry:unknown,now=Date.now()){
 return typeof expiry==='string'&&Number.isFinite(Date.parse(expiry))&&Date.parse(expiry)>now+60_000;
}
// At most 40 REST requests/minute per mirror provider in steady state.
// This is not a shared budget guarantee: the journal and other API clients
// can also make requests. Honor provider backoff independently.
export function mirrorPollInterval(monitoredCount:number,history=false){return Math.max(10000,(2*monitoredCount+1+(history&&monitoredCount>0?1:0))*1500);}
export function providerRetryDelay(header:string|null,now=Date.now()){
 const raw=header?.trim()??'';
 const ms=/^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:0;
 return Math.max(60_000,Math.min(86_400_000,Number.isFinite(ms)?Math.ceil(ms):0));
}
const practiceName=(name:string)=>name==='PRACTICE'||/^PRAC-V2(?:-[A-Z0-9]+)*$/i.test(name);
export async function readProjectXMirror(token:string,signal:AbortSignal,fetcher:typeof fetch=mirrorProjectXFetch,now=Date.now,monitorIds:number[]|null=null,historyAfter?:number|null,carry:(ids:number[])=>Map<number,Row>=()=>new Map(),trading:(id:number,name:string)=>boolean=()=>false){
 if(!token)throw new MirrorError(401,'Stored journal session unavailable.');
 const read=async(route:Route,body:Row,field:string):Promise<Row[]>=>{
  if(!['Account/search','Position/searchOpen','Order/searchOpen','Order/v2/query','Trade/search'].includes(route))throw invalid();
  const response=await fetcher(BASE+route,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',accept:'text/plain'},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(MIRROR_REQUEST_TIMEOUT_MS)]),redirect:'error'});
  if(response.status===401||response.status===403)throw new MirrorError(401,'Stored journal session rejected.',route,undefined,response.status);
  if(response.status===429)throw new MirrorError(429,'Provider rate limit reached.',route,providerRetryDelay(response.headers.get('Retry-After'),now()));
  if(!response.ok)throw new MirrorError(502,'Provider snapshot unavailable.');
  const result:unknown=await response.json();
  if(!object(result)||result.success!==true||result.errorCode!==0||!Array.isArray(result[field])||!(result[field] as unknown[]).every(object))throw invalid();
  if(route==='Order/v2/query'&&(result.totalCount!==(result[field] as Row[]).length||(result[field] as Row[]).length>500))throw invalid();
  return result[field] as Row[];
 };
 const seen=new Set<number>(),practiceEvidenceAccountIds:number[]=[],complete=new Set<number>();
 const accounts=(await read('Account/search',{onlyActiveAccounts:true},'accounts')).flatMap(a=>{
  if(!id(a.id)||seen.has(a.id)||!text(a.name)||!finite(a.balance)||typeof a.canTrade!=='boolean'||typeof a.isVisible!=='boolean')throw invalid();
  seen.add(a.id);
  // Practice accounts, and Combine or XFA accounts the trader turned on.
  // Decided once per read, so permission and complete orders always agree.
  if(practiceName(a.name)||trading(a.id,a.name))complete.add(a.id);
  if(a.isVisible&&a.canTrade&&a.simulated===true&&complete.has(a.id))practiceEvidenceAccountIds.push(a.id);
  return a.isVisible?[{id:a.id,name:a.name,balance:a.balance,canTrade:a.canTrade}]:[];
 });
 // Bound fanout; never silently present a truncated account list as complete.
 if(accounts.length>50)throw new MirrorError(502,'Account count exceeds the mirror safety limit.');
 const accountReceivedAt=now();
 const scoped=(rows:Row[],accountId:number)=>{
  const seen=new Set<number>();
  for(const r of rows){
   if(r.accountId!==accountId||!id(r.id)||seen.has(r.id)||!id(r.size)||!text(r.contractId,128))throw invalid();
   seen.add(r.id);
  }
  return rows;
 };
 const monitored=accounts.filter(a=>monitorIds===null||monitorIds.includes(a.id));
 // Quiet accounts keep their last result while the stream carries their
 // changes (AccountReadPlan); it is marked so no check takes it as new.
 const kept=carry(monitored.map(a=>a.id));
 const snapshots:MirrorAccountRow[]=[];let readCount=0;
 for(const a of monitored){
  if(signal.aborted)throw new MirrorError(502,'Snapshot cancelled.');
  const completeOrders=complete.has(a.id);
  // Just turned on: the last read did not have its complete orders yet.
  const previous=kept.get(a.id);
  if(previous&&(!completeOrders||previous.orderCoverage==='complete')){snapshots.push({...(previous as MirrorAccountRow),accountId:a.id,carried:true});continue;}
  readCount++;
  try{
   const [positionRows,orderRows]=await Promise.all([read('Position/searchOpen',{accountId:a.id},'positions'),completeOrders?read('Order/v2/query',{filter:{accountId:a.id,statuses:[1,6,7,8]},pageSize:500,pageOffset:0,includeTotalCount:true},'orders'):read('Order/searchOpen',{accountId:a.id},'orders')]);
   const positions=scoped(positionRows,a.id).map(p=>{
    if(!id(p.id)||!text(p.contractId,128)||!id(p.size)||![1,2].includes(Number(p.type))||typeof p.type!=='number'||!finite(p.averagePrice))throw invalid();
    return {id:p.id,contractId:p.contractId,side:p.type===1?'Long':'Short',size:p.size,averagePrice:p.averagePrice};
   });
   const orders=scoped(orderRows,a.id).map(o=>{
    if(!Number.isSafeInteger(o.type)||![0,1].includes(Number(o.side))||typeof o.side!=='number'||!Number.isSafeInteger(o.status))throw invalid();
    for(const k of ['limitPrice','stopPrice','trailPrice','filledPrice','fillVolume'])if(o[k]!=null&&!finite(o[k]))throw invalid();
    if(completeOrders&&(![1,6,7,8].includes(Number(o.status))||['parentOrderId','linkedOrderId'].some(k=>o[k]!=null&&!id(o[k]))))throw invalid();
    return {id:o.id,contractId:o.contractId,...(completeOrders?{parentOrderId:o.parentOrderId??null,linkedOrderId:o.linkedOrderId??null}:{}),side:o.side===0?'Buy':'Sell',size:o.size,type:o.type,status:o.status,limitPrice:o.limitPrice??null,stopPrice:o.stopPrice??null,trailPrice:o.trailPrice??null,filledPrice:o.filledPrice??null,fillVolume:o.fillVolume??null,updatedAt:typeof o.updateTimestamp==='string'&&Number.isFinite(Date.parse(o.updateTimestamp))?Date.parse(o.updateTimestamp):null};
   });
   snapshots.push({accountId:a.id,positions,orders,orderCoverage:completeOrders?'complete':'open-only',receivedAt:now(),error:null});
  }catch(e){
   if(e instanceof ProjectXBudgetError||e instanceof MirrorError&&(e.status===401||e.status===429))throw e;
   if(signal.aborted)throw new MirrorError(502,'Snapshot cancelled.');
   snapshots.push({accountId:a.id,positions:null,orders:null,receivedAt:null,error:'Account details unavailable.'});
  }
 }
 // Fetch one monitored account's rolling history per poll, in stable ID order.
 // A complete response replaces that account's previous window, preserving voids
 // and corrections without inserting anything into the canonical journal.
 let history:{accountId:number;startAt:number;endAt:number;receivedAt:number|null;trades:ProjectXTradeLeg[]|null;error:string|null;truncated:boolean;grouped?:ReturnType<typeof projectLiveHistory>}|null=null;
 if(historyAfter!==undefined&&monitored.length){
  const ids=monitored.map(a=>a.id).sort((a,b)=>a-b);
  const accountId=ids.find(id=>historyAfter===null||id>historyAfter)??ids[0];
  const endAt=now(),startAt=endAt-86400000;
  try{
   const rows=await read('Trade/search',{accountId,startTimestamp:new Date(startAt).toISOString(),endTimestamp:new Date(endAt).toISOString()},'trades');
   const allowed=new Set([accountId]),seen=new Set<number>(),trades:ProjectXTradeLeg[]=[];
   for(const row of rows){
    const t=normalizeProjectXTradeLeg(row,allowed);
    if(!t||seen.has(t.id)||Date.parse(t.creationTimestamp)<startAt||Date.parse(t.creationTimestamp)>endAt)throw invalid();
    seen.add(t.id);trades.push(t);
   }
   trades.sort((a,b)=>Date.parse(b.creationTimestamp)-Date.parse(a.creationTimestamp)||b.id-a.id);
   history={accountId,startAt,endAt,receivedAt:now(),trades:trades.slice(0,2000),error:null,truncated:trades.length>2000,grouped:projectLiveHistory(trades.slice(0,2000),trades.length>2000)};
  }catch(e){
   if(e instanceof ProjectXBudgetError||e instanceof MirrorError&&(e.status===401||e.status===429))throw e;
   if(signal.aborted)throw new MirrorError(502,'Snapshot cancelled.');
   history={accountId,startAt,endAt,receivedAt:null,trades:null,error:'Execution history unavailable.',truncated:false};
  }
 }
 const interval=mirrorPollInterval(readCount,historyAfter!==undefined);
 return {practiceEvidenceAccountIds,accountsRead:readCount,accountsKept:snapshots.filter(s=>s.carried).length,accounts:accounts.map(a=>({...a,monitored:monitored.some(m=>m.id===a.id)})),snapshots,accountReceivedAt,monitorIds,history,nextPollMs:interval,minPollMs:interval};
}
