// Read the same stored physical-account legs and reconstruction as the
// importer. No provider traffic, writes, name matching or copy multipliers.
import {createRequire} from 'node:module';
import type {Db} from '../db/connection';
import {reconstructProjectXPositions,type ProjectXTradeLeg} from './ProjectXReconstruction';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
const require=createRequire(import.meta.url);
const {calculateTradeStats}=require('../../../client/utils/backtestingReplay.js') as {calculateTradeStats:(rows:{pnl:number}[])=>{total:number;wins:number;losses:number;breakeven:number;winRate:number;grossProfit:number;grossLoss:number;netPnl:number;profitFactor:number|null}};
const {replayTradingDay}=require('../../../client/utils/replayDailyStats.js') as {replayTradingDay:(seconds:number)=>string|null};
const MAX_LEGS=100000;
type Row={trade_id:number;raw_json:string;updated_at:string};
type Scope=ReturnType<typeof calculateTradeStats>&{realizedPnl:number};
export function readProjectXJournalStatistics(db:Db,userId:string,connectionId:string,accountId:number,overrides:readonly string[]=[],now=Date.now()){
 const day=replayTradingDay(now/1000);
 const empty={accountId,day,scopes:null as {today:Scope;month:Scope;account:Scope}|null,lastImportedAt:null as number|null,missingCosts:false};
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
 // The canonical importer treats absent costs as zero; disclose that
 // assumption rather than silently inventing fees. Cash P/L is assigned
 // to execution days, round trips to their final exit day.
 const scope=(includes:(date:string)=>boolean):Scope=>{
  const positions=reconstructed.positions.filter(p=>includes(replayTradingDay(Date.parse(p.exitTime)/1000)??''));
  const cents=active.filter(l=>includes(replayTradingDay(Date.parse(l.creationTimestamp)/1000)??'')).reduce((sum,l)=>sum+Math.round(((l.profitAndLoss??0)-(l.fees??0)-(l.commissions??0))*100),0);
  return {...calculateTradeStats(positions.map(p=>({pnl:p.netPL}))),realizedPnl:cents/100};
 };
 return {...empty,lastImportedAt:lastImportedAt||null,missingCosts,
  status:reconstructed.warnings.length?'incomplete' as const:'available' as const,
  scopes:{today:scope(d=>d===day),month:scope(d=>d.startsWith(day.slice(0,7)+'-')),account:scope(()=>true)}};
}
