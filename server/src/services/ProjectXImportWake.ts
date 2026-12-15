import type {Db} from '../db/connection';
import type {ProjectXConnectionRow} from '../bindings';
import {createHash} from 'node:crypto';
import {normalizeStreamTrade} from './ProjectXUserMirror';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
import {appendStreamTrade,establishStreamBaseline,invalidateStreamImport,streamBaselineReady,streamLegUnverified,hasUnverifiedStreamLegs} from './ProjectXStreamImport';

const DAY=86400000, SETTLE=5000, MIN_ATTEMPT_SPACING=60000, MAX_EVIDENCE=256, INTEGRITY_INTERVAL=3600000;
export type ImportWake={generation:number;pending:number;due_ms:number;earliest_trade_ms:number;last_signature:string;full_retry_after_ms:number;streamOnly?:boolean};
type Source={owner:string;broker:string;auto_sync_enabled:number;auto_sync_events_enabled:number;selected_accounts:string|null;copytrade_config:string|null;access_token:string|null;token_expires_at:string|null;api_key:string|null};
const parse=(s:string|null):unknown=>{try{return s===null?null:JSON.parse(s);}catch{return null;}};
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const legSignature=(leg:NonNullable<ReturnType<typeof normalizeStreamTrade>>)=>createHash('sha256').update(JSON.stringify({...leg,creationTimestamp:new Date(leg.creationTimestamp).toISOString()})).digest('hex');
export function selectedJournalAccounts(row:Pick<Source,'selected_accounts'|'copytrade_config'>):number[]{
 const ids=parse(row.selected_accounts);
 if(!Array.isArray(ids)||!ids.length||!ids.every(id))return [];
 const copy=parse(row.copytrade_config);
 if(copy&&typeof copy==='object'&&'leadAccountId' in copy)return id(copy.leadAccountId)?[copy.leadAccountId]:[];
 return ids;
}
export function readImportWake(db:Db,source:string):ImportWake|null{
 const row=(db.prepare('SELECT generation,pending,due_ms,earliest_trade_ms,last_signature,full_retry_after_ms FROM projectx_import_wake WHERE source_id=?').get(source) as ImportWake|undefined)??null;
 if(row&&streamBaselineReady(db,source))row.streamOnly=true;return row;
}
// Called once at the server-owned hub event boundary, not once per browser.
// A validated append can update the journal immediately; REST remains the independent integrity/repair path. No network calls here.
export function recordImportWake(db:Db,owner:string,source:string,version:string,accounts:readonly number[],target:string,args:unknown,now=Date.now()):boolean{
 if(target!=='GatewayUserTrade')return false;
 const trade=normalizeStreamTrade(args,new Set(accounts));
 if(!trade)return false;
 const row=db.prepare('SELECT b.owner,b.broker,p.auto_sync_enabled,p.auto_sync_events_enabled,p.selected_accounts,p.copytrade_config,p.access_token,p.token_expires_at,p.api_key FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=?').get(source) as Source|undefined;
 if(!row||row.owner!==owner||row.broker!=='projectx'||row.auto_sync_enabled!==1||row.auto_sync_events_enabled!==1||!row.api_key||row.access_token!==version||!row.token_expires_at||!(Date.parse(row.token_expires_at)>now)||!selectedJournalAccounts(row).includes(trade.accountId))return false;
 const at=Date.parse(trade.creationTimestamp);
 if(at>now+60000)return false;
 const signature=legSignature(trade);
 return db.transaction(()=>{
  const prior=readImportWake(db,source);
  const existing=db.prepare('SELECT signature FROM projectx_import_evidence WHERE source_id=? AND account_id=? AND trade_id=?').get(source,trade.accountId,trade.id) as {signature:string}|undefined;
  if(prior?.last_signature===signature||existing?.signature===signature)return false;
  // Missing P/L is not evidence of an opening execution.
  const raw=Array.isArray(args)?args[0]:null;
  const applied=!!raw&&typeof raw==='object'&&Object.hasOwn(raw,'profitAndLoss')&&appendStreamTrade(db,owner,source,trade);
  if(!applied)invalidateStreamImport(db,source);
  const due=now+(applied?INTEGRITY_INTERVAL:SETTLE);
  db.prepare(`INSERT INTO projectx_import_wake(source_id,generation,pending,due_ms,earliest_trade_ms,last_signature) VALUES(?,1,1,?,?,?)
   ON CONFLICT(source_id) DO UPDATE SET generation=generation+1,pending=1,
   due_ms=CASE WHEN pending=1 THEN min(due_ms,excluded.due_ms) ELSE excluded.due_ms END,
   earliest_trade_ms=CASE WHEN pending=1 THEN min(earliest_trade_ms,excluded.earliest_trade_ms) ELSE excluded.earliest_trade_ms END,
   last_signature=excluded.last_signature,
   full_retry_after_ms=CASE WHEN pending=0 THEN 0 ELSE full_retry_after_ms END`).run(source,due,at,signature);
  const count=(db.prepare('SELECT count(*) AS n FROM projectx_import_evidence WHERE source_id=?').get(source) as {n:number}).n;
  if(existing||count<MAX_EVIDENCE)db.prepare('INSERT INTO projectx_import_evidence VALUES(?,?,?,?) ON CONFLICT(source_id,account_id,trade_id) DO UPDATE SET signature=excluded.signature').run(source,trade.accountId,trade.id,signature);
  else {
   // Bounded overflow: a full reconciliation is required. Never let an
   // unbounded burst consume disk or memory.
   db.prepare('UPDATE projectx_import_wake SET earliest_trade_ms=min(earliest_trade_ms,?) WHERE source_id=?').run(now-DAY-1,source);
  }
  return true;
 })();
}
// Snapshot generation before work; a later execution must survive completion.
// Keep the last signature after acknowledgement to suppress repeated notices.
export function acknowledgeImportWake(db:Db,source:string,generation:number):boolean{
 return db.transaction(()=>{
  const changed=db.prepare('UPDATE projectx_import_wake SET pending=0 WHERE source_id=? AND generation=? AND pending=1').run(source,generation).changes===1;
  if(changed)db.prepare('DELETE FROM projectx_import_evidence WHERE source_id=?').run(source);
  return changed;
 })();
}
// Reconnect/startup means coverage is uncertain even without a trade event.
export function recordImportGap(db:Db,source:string,since:number,now=Date.now()){
 invalidateStreamImport(db,source);
 db.prepare(`INSERT INTO projectx_import_wake(source_id,generation,pending,due_ms,earliest_trade_ms,last_signature) VALUES(?,1,1,?,?, '')
 ON CONFLICT(source_id) DO UPDATE SET generation=generation+1,pending=1,
 due_ms=CASE WHEN pending=1 THEN min(due_ms,excluded.due_ms) ELSE excluded.due_ms END,
 earliest_trade_ms=CASE WHEN pending=1 THEN min(earliest_trade_ms,excluded.earliest_trade_ms) ELSE excluded.earliest_trade_ms END`).run(source,now+SETTLE,Number.isFinite(since)?since:now-DAY-1);
}
// Confirmation uses canonical stored REST evidence, never a browser ack.
export function confirmImportWake(db:Db,source:string,generation:number,full:boolean,now=Date.now()):boolean{
 const pending=readImportWake(db,source);
 if(!pending?.pending||pending.generation!==generation||hasUnverifiedStreamLegs(db,source))return false;
 if(pending.earliest_trade_ms<=now-DAY&&!full&&pending.full_retry_after_ms<=now)return false;
 const evidence=db.prepare('SELECT account_id,trade_id,signature FROM projectx_import_evidence WHERE source_id=?').all(source) as {account_id:number;trade_id:number;signature:string}[];
 for(const e of evidence){
  if(streamLegUnverified(db,source,e.account_id,e.trade_id))return false;
  const stored=db.prepare('SELECT raw_json FROM projectx_trade_legs WHERE broker_connection_id=? AND account_id=? AND trade_id=?').get(source,e.account_id,e.trade_id) as {raw_json:string}|undefined;
  const leg=stored&&normalizeProjectXTradeLeg(parse(stored.raw_json),new Set([e.account_id]));
  if(!leg||legSignature(leg)!==e.signature)return false;
 }
 const acknowledged=acknowledgeImportWake(db,source,generation);
 if(acknowledged)establishStreamBaseline(db,source);
 return acknowledged;
}
export function deferImportWake(db:Db,source:string,generation:number,due:number,fullCompleted=false,now=Date.now()){
 // A full scan that still leaves uncertain evidence must not repeat on
 // every fallback poll. Retain evidence and allow another full scan in an hour.
 db.prepare('UPDATE projectx_import_wake SET due_ms=max(due_ms,?),full_retry_after_ms=CASE WHEN ? THEN max(full_retry_after_ms,?) ELSE full_retry_after_ms END WHERE source_id=? AND generation=? AND pending=1').run(due,fullCompleted?1:0,now+INTEGRITY_INTERVAL,source,generation);
}
type Schedule=Pick<ProjectXConnectionRow,'auto_sync_enabled'|'auto_sync_events_enabled'|'auto_sync_next_at'|'auto_sync_last_attempt_at'|'auto_sync_last_error'|'token_expires_at'|'auto_sync_last_result'>;
export function decideImportWake(connection:Omit<Schedule,'auto_sync_last_result'>&Partial<Pick<Schedule,'auto_sync_last_result'>>,wake:ImportWake|null,now=Date.now(),healthyStream=false){
 if(!connection.auto_sync_events_enabled){wake=null;healthyStream=false;}
 const next=connection.auto_sync_next_at?Date.parse(connection.auto_sync_next_at):0;
 const attempted=connection.auto_sync_last_attempt_at?Date.parse(connection.auto_sync_last_attempt_at):0;
 const fallbackDue=!Number.isFinite(next)||next<=now;
 // Only an explicitly enabled, acknowledged independent stream with no
 // pending evidence or recent sync failure may reduce ordinary polling.
 const integrityOnly=healthyStream&&(!wake?.pending||wake.streamOnly===true)&&!connection.auto_sync_last_error&&connection.auto_sync_last_result?.partial!==true&&attempted>0;
 const timed=connection.auto_sync_enabled&&fallbackDue&&(!integrityOnly||attempted+INTEGRITY_INTERVAL<=now);
 // Never bypass an explicit error retry time, a recently completed job, or
 // wake a new authentication. Pending evidence and unhealthy streams
 // retain the configured fallback polling cadence.
 const event=connection.auto_sync_enabled&&!!wake?.pending&&wake.due_ms<=now
  &&(!Number.isFinite(attempted)||attempted+MIN_ATTEMPT_SPACING<=now)
  &&(!connection.auto_sync_last_error||timed)
  &&!!connection.token_expires_at&&Date.parse(connection.token_expires_at)>now;
 return {due:timed||event,trigger:event&&!timed?'execution' as const:'scheduled' as const,
  generation:wake?.pending?wake.generation:null,
  fullHistory:!!wake?.pending&&wake.earliest_trade_ms<=now-DAY&&wake.full_retry_after_ms<=now};
}
