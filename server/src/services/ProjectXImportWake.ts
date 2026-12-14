import type {Db} from '../db/connection';
import type {ProjectXConnectionRow} from '../bindings';
import {createHash} from 'node:crypto';
import {normalizeStreamTrade} from './ProjectXUserMirror';

const DAY=86400000, SETTLE=5000, MIN_ATTEMPT_SPACING=60000;
export type ImportWake={generation:number;pending:number;due_ms:number;earliest_trade_ms:number;last_signature:string};
type Source={owner:string;broker:string;auto_sync_enabled:number;selected_accounts:string|null;copytrade_config:string|null;access_token:string|null;token_expires_at:string|null;api_key:string|null};
const parse=(s:string|null):unknown=>{try{return s===null?null:JSON.parse(s);}catch{return null;}};
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
function selectedAccounts(row:Source):number[]{
 const ids=parse(row.selected_accounts);
 if(!Array.isArray(ids)||!ids.length||!ids.every(id))return [];
 const copy=parse(row.copytrade_config);
 if(copy&&typeof copy==='object'&&'leadAccountId' in copy)return id(copy.leadAccountId)?[copy.leadAccountId]:[];
 return ids;
}
export function readImportWake(db:Db,source:string):ImportWake|null{
 return (db.prepare('SELECT generation,pending,due_ms,earliest_trade_ms,last_signature FROM projectx_import_wake WHERE source_id=?').get(source) as ImportWake|undefined)??null;
}
// Called once at the server-owned hub event boundary, not once per browser.
// No REST call, credential renewal or journal write is performed here.
export function recordImportWake(db:Db,owner:string,source:string,version:string,accounts:readonly number[],target:string,args:unknown,now=Date.now()):boolean{
 if(target!=='GatewayUserTrade')return false;
 const trade=normalizeStreamTrade(args,new Set(accounts));
 if(!trade)return false;
 const row=db.prepare('SELECT b.owner,b.broker,p.auto_sync_enabled,p.selected_accounts,p.copytrade_config,p.access_token,p.token_expires_at,p.api_key FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=?').get(source) as Source|undefined;
 if(!row||row.owner!==owner||row.broker!=='projectx'||row.auto_sync_enabled!==1||!row.api_key||row.access_token!==version||!row.token_expires_at||!(Date.parse(row.token_expires_at)>now)||!selectedAccounts(row).includes(trade.accountId))return false;
 const at=Date.parse(trade.creationTimestamp);
 if(at>now+60000)return false;
 const signature=createHash('sha256').update(JSON.stringify(trade)).digest('hex');
 return db.transaction(()=>{
  const prior=readImportWake(db,source);
  if(prior?.last_signature===signature)return false;
  db.prepare(`INSERT INTO projectx_import_wake(source_id,generation,pending,due_ms,earliest_trade_ms,last_signature) VALUES(?,1,1,?,?,?)
   ON CONFLICT(source_id) DO UPDATE SET generation=generation+1,pending=1,
   due_ms=CASE WHEN pending=1 THEN min(due_ms,excluded.due_ms) ELSE excluded.due_ms END,
   earliest_trade_ms=CASE WHEN pending=1 THEN min(earliest_trade_ms,excluded.earliest_trade_ms) ELSE excluded.earliest_trade_ms END,
   last_signature=excluded.last_signature`).run(source,now+SETTLE,at,signature);
  return true;
 })();
}
// Snapshot generation before work; a later execution must survive completion.
// Keep the last signature after acknowledgement to suppress repeated notices.
export function acknowledgeImportWake(db:Db,source:string,generation:number):boolean{
 return db.prepare('UPDATE projectx_import_wake SET pending=0 WHERE source_id=? AND generation=? AND pending=1').run(source,generation).changes===1;
}
type Schedule=Pick<ProjectXConnectionRow,'auto_sync_enabled'|'auto_sync_next_at'|'auto_sync_last_attempt_at'|'auto_sync_last_error'|'token_expires_at'>;
export function decideImportWake(connection:Schedule,wake:ImportWake|null,now=Date.now()){
 const next=connection.auto_sync_next_at?Date.parse(connection.auto_sync_next_at):0;
 const attempted=connection.auto_sync_last_attempt_at?Date.parse(connection.auto_sync_last_attempt_at):0;
 const timed=connection.auto_sync_enabled&&(!Number.isFinite(next)||next<=now);
 // Never bypass an explicit error retry time, a recently completed job, or
 // wake a new authentication. Existing periodic sync remains authoritative
 // while stream completeness and unattended session ownership are unverified.
 const event=connection.auto_sync_enabled&&!!wake?.pending&&wake.due_ms<=now
  &&(!Number.isFinite(attempted)||attempted+MIN_ATTEMPT_SPACING<=now)
  &&(!connection.auto_sync_last_error||timed)
  &&!!connection.token_expires_at&&Date.parse(connection.token_expires_at)>now;
 return {due:timed||event,trigger:event&&!timed?'execution' as const:'scheduled' as const,
  generation:wake?.pending?wake.generation:null,
  fullHistory:!!wake?.pending&&wake.earliest_trade_ms<=now-DAY};
}
