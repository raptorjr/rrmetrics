// Read the same stored physical-account legs and reconstruction as the
// importer. No provider traffic, writes, name matching or copy multipliers.
import {createRequire} from 'node:module';
import type {Db} from '../db/connection';
import {reconstructProjectXPositions,type ProjectXTradeLeg,type ReconstructedPosition} from './ProjectXReconstruction';
import {csvTestAudit} from './CsvTestJournal';
import {planTopstepCsvApiReconciliation, type TopstepCsvAccountBinding} from './TopstepCsvApiReconciliation';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
import {matchLiveEntryDrawings} from '../db/live-drawing-evidence';
import {matchLiveEntryStrategies} from '../db/live-strategy-evidence';
import {matchLiveManagementObservations} from '../db/live-management-evidence';
import {liveReviewIdentity,liveReviewSummaries,readLiveTradeReview,writeLiveTradeReview} from '../db/live-trade-reviews';
const require=createRequire(import.meta.url);
const {calculateTradeStats}=require('../../../client/utils/backtestingReplay.js') as {calculateTradeStats:(rows:{pnl:number}[])=>{total:number;wins:number;losses:number;breakeven:number;winRate:number;grossProfit:number;grossLoss:number;netPnl:number;profitFactor:number|null}};
const {replayTradingDay}=require('../../../client/utils/replayDailyStats.js') as {replayTradingDay:(seconds:number)=>string|null};
const MAX_LEGS=100000;
type Row={trade_id:number;raw_json:string;updated_at:string};
type Scope=ReturnType<typeof calculateTradeStats>&{realizedPnl:number};
function readJournalAccount(db:Db,userId:string,connectionId:string,accountId:number,overrides:readonly string[],now:number){
 const day=replayTradingDay(now/1000);
 const empty={accountId,day,lastImportedAt:null as number|null,missingCosts:false,legs:null as ProjectXTradeLeg[]|null,active:[] as ProjectXTradeLeg[],positions:[] as ReconstructedPosition[]};
 const rows=db.prepare(`SELECT l.trade_id,l.raw_json,l.updated_at FROM projectx_trade_legs l
 JOIN broker_connections b ON b.id=l.broker_connection_id
 WHERE b.owner=? AND b.broker='projectx' AND l.broker_connection_id=? AND l.account_id=?
 ORDER BY l.creation_timestamp,l.trade_id LIMIT ?`).all(userId,connectionId,accountId,MAX_LEGS+1) as Row[];
 if(!rows.length)return {...empty,status:'unimported' as const};
 if(!day||rows.length>MAX_LEGS)return {...empty,status:'incomplete' as const};
 const allowed=new Set([accountId]),legs:ProjectXTradeLeg[]=[];
 let lastImportedAt=0;
 for(const row of rows){
  let leg:ProjectXTradeLeg|null=null;
  try{leg=normalizeProjectXTradeLeg(JSON.parse(row.raw_json),allowed);}catch{}
  if(!leg||leg.id!==row.trade_id||Date.parse(leg.creationTimestamp)>now)return {...empty,status:'incomplete' as const};
  legs.push(leg);
  const updated=Date.parse(row.updated_at);
  if(Number.isFinite(updated))lastImportedAt=Math.max(lastImportedAt,updated);
 }
 const evidence=new Set(overrides.filter(key=>typeof key==='string'&&key.startsWith(accountId+':')));
 const reconstructed=reconstructProjectXPositions(legs,evidence);
 const active=legs.filter(leg=>!leg.voided||evidence.has(leg.accountId+':'+leg.orderId));
 const missingCosts=active.some(l=>l.fees===null||l.commissions===null);
 return {...empty,legs,active,positions:reconstructed.positions,lastImportedAt:lastImportedAt||null,missingCosts,status:reconstructed.warnings.length?'incomplete' as const:'available' as const};
}
/** Inspect only this owner's saved CSV test account and local ProjectX mirror. */
export function previewTopstepCsvApiReconciliation(
 db:Db,owner:string,csvTestAccountId:string,binding:TopstepCsvAccountBinding,overrides:readonly string[]=[],now=Date.now(),
){
 const csv=csvTestAudit(db,owner,csvTestAccountId);
 if(csv.sourceAccount!==binding.sourceAccount)throw Error('The saved CSV source account does not match the binding.');
 const snapshot=readJournalAccount(db,owner,binding.connectionId,binding.accountId,overrides,now);
 return {
  status:snapshot.status,
  csvIssues:csv.derived.issues,
  plan:snapshot.legs?planTopstepCsvApiReconciliation(csv.derived.positions,binding,{
   connectionId:binding.connectionId,accountId:binding.accountId,legs:snapshot.legs,reinstatedVoidedOrderKeys:new Set(overrides),
  }):null,
 };
}

export function readProjectXJournalStatistics(db:Db,userId:string,connectionId:string,accountId:number,overrides:readonly string[]=[],now=Date.now()){
 const {legs,active,positions:completed,...meta}=readJournalAccount(db,userId,connectionId,accountId,overrides,now);
 const day=meta.day;
 if(!legs||!day)return {...meta,scopes:null};
 // The canonical importer treats absent costs as zero; disclose that
 // assumption rather than silently inventing fees. Cash P/L is assigned
 // to execution days, round trips to their final exit day.
 const scope=(includes:(date:string)=>boolean):Scope=>{
  const positions=completed.filter(p=>includes(replayTradingDay(Date.parse(p.exitTime)/1000)??''));
  const cents=active.filter(l=>includes(replayTradingDay(Date.parse(l.creationTimestamp)/1000)??'')).reduce((sum,l)=>sum+Math.round(((l.profitAndLoss??0)-(l.fees??0)-(l.commissions??0))*100),0);
  return {...calculateTradeStats(positions.map(p=>({pnl:p.netPL}))),realizedPnl:cents/100};
 };
 return {...meta,scopes:{today:scope(d=>d===day),month:scope(d=>d.startsWith(day.slice(0,7)+'-')),account:scope(()=>true)}};
}

// Chart execution history is independent of the paginated trade table.
export function readProjectXJournalChartExecutions(db:Db,userId:string,connectionId:string,accountId:number,overrides:readonly string[]=[],now=Date.now()){
 const {legs,active,positions,...meta}=readJournalAccount(db,userId,connectionId,accountId,overrides,now);
 // Include void records so explicit corrections can suppress old markers.
 // Corroborated reinstatements use the same canonical active set as statistics.
 const activeIds=new Set(active.map(l=>l.id));
 const trades=(legs??[]).map(l=>activeIds.has(l.id)&&l.voided?{...l,voided:false}:l);
 return {accountId,status:meta.status,lastImportedAt:meta.lastImportedAt,trades,grouped:{positions,incomplete:meta.status==='incomplete'}};
}

// Reconstruct across the entire saved account before filtering; an entry
// before the selected period must still accompany its closing trade.
export type JournalHistoryScope='today'|'month'|'account';
const HISTORY_PAGE_SIZE=25;
export function readProjectXJournalHistory(db:Db,userId:string,connectionId:string,accountId:number,scope:JournalHistoryScope,page:number,otherPage:number,overrides:readonly string[]=[],now=Date.now()){
 const {legs,active,positions,...meta}=readJournalAccount(db,userId,connectionId,accountId,overrides,now);
 const empty={...meta,scope,page:0,otherPage:0,total:null as number|null,otherTotal:null as number|null,trades:[] as ProjectXTradeLeg[],grouped:{positions:[] as ReconstructedPosition[],incomplete:meta.status==='incomplete'},otherExecutions:[] as ProjectXTradeLeg[]};
 if(!legs||!meta.day)return empty;
 const day=meta.day;
 const includes=(timestamp:string)=>{
  const date=replayTradingDay(Date.parse(timestamp)/1000);
  return scope==='account'||date!==null&&(scope==='today'?date===day:date.slice(0,7)===day.slice(0,7));
 };
 const used=new Set(positions.flatMap(p=>p.tradeIds));
 const closed=positions.filter(p=>includes(p.exitTime)).sort((a,b)=>Date.parse(b.exitTime)-Date.parse(a.exitTime)||b.positionKey.localeCompare(a.positionKey));
 const other=legs.filter(l=>!used.has(l.id)&&includes(l.creationTimestamp)).sort((a,b)=>Date.parse(b.creationTimestamp)-Date.parse(a.creationTimestamp)||b.id-a.id);
 const clamp=(n:number,total:number)=>Math.min(Math.max(0,n),Math.max(0,Math.ceil(total/HISTORY_PAGE_SIZE)-1));
 const actualPage=clamp(page,closed.length),actualOther=clamp(otherPage,other.length);
 const selected=closed.slice(actualPage*HISTORY_PAGE_SIZE,(actualPage+1)*HISTORY_PAGE_SIZE);
 const ids=new Set(selected.flatMap(p=>p.tradeIds));
 return {...empty,page:actualPage,otherPage:actualOther,total:closed.length,otherTotal:other.length,trades:legs.filter(l=>ids.has(l.id)),grouped:{positions:selected,incomplete:meta.status==='incomplete'},otherExecutions:other.slice(actualOther*HISTORY_PAGE_SIZE,(actualOther+1)*HISTORY_PAGE_SIZE)};
}

// On-demand local review evidence, not a provider request or journal write.
export function readProjectXJournalDrawingEvidence(db:Db,userId:string,connectionId:string,accountId:number,positionKey:string,overrides:readonly string[]=[],now=Date.now(),fingerprint?:string){
 const {legs,positions}=readJournalAccount(db,userId,connectionId,accountId,overrides,now);
 const position=positions.find(p=>p.positionKey===positionKey);
 if(!legs||!position)return null;
 const identity=liveReviewIdentity(position,new Map(legs.map(l=>[l.id,l])));
 if(!identity||fingerprint!==undefined&&identity.fingerprint!==fingerprint)return null;
 return {positionKey,contractId:position.contractId,fingerprint:identity.fingerprint,observations:matchLiveEntryDrawings(db,connectionId,position,legs),strategyObservations:matchLiveEntryStrategies(db,userId,connectionId,position,legs),managementObservations:matchLiveManagementObservations(db,userId,connectionId,position,legs)};
}

// Resolve current canonical identity immediately before every review read/write.
// The synchronous DB operation cannot interleave with a journal correction.
export function accessProjectXJournalReview(db:Db,userId:string,connectionId:string,accountId:number,positionKey:string,fingerprint:string,action:'read'|'save',raw:unknown,overrides:readonly string[]=[],now=Date.now()){
 const {legs,positions}=readJournalAccount(db,userId,connectionId,accountId,overrides,now);
 const position=positions.find(p=>p.positionKey===positionKey);
 const identity=legs&&position?liveReviewIdentity(position,new Map(legs.map(l=>[l.id,l]))):null;
 if(!identity)return {error:'Imported completed trade unavailable.',status:404} as const;
 if(identity.fingerprint!==fingerprint)return {error:'Imported executions changed. Refresh trade history before reviewing.',status:409} as const;
 if(action==='save')return writeLiveTradeReview(db,userId,connectionId,accountId,identity,raw);
 return readLiveTradeReview(db,userId,connectionId,accountId,identity)??{error:'Imported trade unavailable.',status:404} as const;
}
export function projectXJournalReviewSummaries(db:Db,owner:string,connectionId:string,accountId:number,history:ReturnType<typeof readProjectXJournalHistory>){
 return liveReviewSummaries(db,owner,connectionId,accountId,history.grouped.positions,history.trades);
}
