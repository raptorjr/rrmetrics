import type {Db} from '../db/connection';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
import {reconcileProjectXHistory} from './ProjectXSync';
import {createHash} from 'node:crypto';
const stores=new WeakSet<Db>();
function setup(db:Db){
 if(stores.has(db))return;
 db.exec(`CREATE TABLE IF NOT EXISTS projectx_stream_import_state(
 source_id TEXT PRIMARY KEY REFERENCES broker_connections(id) ON DELETE CASCADE,
 baseline TEXT, revision INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS projectx_stream_unverified(
 source_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL,trade_id INTEGER NOT NULL,PRIMARY KEY(source_id,account_id,trade_id));`);
 stores.add(db);
}
type Metadata={owner:string;last_sync_time:string|null;is_eval:number;selected_accounts:string|null;account_settings:string|null;copytrade_config:string|null;reinstated_order_keys:string|null;auto_sync_last_result:string|null;auto_sync_started_at:string|null};
const parse=(s:string|null)=>{try{return s?JSON.parse(s):null;}catch{return null;}};
function metadata(db:Db,source:string):Metadata|undefined{
 // Old isolated fixtures intentionally lack full journal schema.
 const cols=db.prepare('PRAGMA table_info(projectx_connections)').all() as {name:string}[];
 if(!['account_settings','auto_sync_last_result','auto_sync_started_at','reinstated_order_keys'].every(k=>cols.some(c=>c.name===k)))return undefined;
 return db.prepare(`SELECT b.owner,b.last_sync_time,b.is_eval,p.selected_accounts,p.account_settings,p.copytrade_config,p.reinstated_order_keys,p.auto_sync_last_result,p.auto_sync_started_at
 FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id WHERE b.id=? AND b.broker='projectx'`).get(source) as Metadata|undefined;
}
const healthyResult=(m:Metadata)=>{const r=parse(m.auto_sync_last_result);return !!r&&!r.error&&!r.partial&&!r.openPositionMismatch&&!r.positionCheckErrors?.length;};
const fingerprint=(m:Metadata)=>createHash('sha256').update(JSON.stringify([m.owner,m.last_sync_time,m.is_eval,m.selected_accounts,m.account_settings,m.copytrade_config,m.reinstated_order_keys])).digest('hex');
export function invalidateStreamImport(db:Db,source:string){setup(db);db.prepare('UPDATE projectx_stream_import_state SET baseline=NULL WHERE source_id=?').run(source);}
export function streamImportRevision(db:Db,source:string){setup(db);return (db.prepare('SELECT revision FROM projectx_stream_import_state WHERE source_id=?').get(source) as {revision:number}|undefined)?.revision??0;}
export function streamBaselineReady(db:Db,source:string){setup(db);const m=metadata(db,source);return !!m?.last_sync_time&&healthyResult(m)&&(db.prepare('SELECT baseline FROM projectx_stream_import_state WHERE source_id=?').get(source) as {baseline:string|null}|undefined)?.baseline===fingerprint(m);}
export function establishStreamBaseline(db:Db,source:string){
 setup(db);const m=metadata(db,source),result=m&&parse(m.auto_sync_last_result);
 if(!m?.last_sync_time||!result||result.error||result.partial||result.openPositionMismatch||result.positionCheckErrors?.length){invalidateStreamImport(db,source);return;}
 db.prepare('INSERT INTO projectx_stream_import_state(source_id,baseline) VALUES(?,?) ON CONFLICT(source_id) DO UPDATE SET baseline=excluded.baseline').run(source,fingerprint(m));
}
export function hasUnverifiedStreamLegs(db:Db,source:string){setup(db);return !!db.prepare('SELECT 1 FROM projectx_stream_unverified WHERE source_id=? LIMIT 1').get(source);}
export function streamLegUnverified(db:Db,source:string,account:number,trade:number){
 setup(db);return !!db.prepare('SELECT 1 FROM projectx_stream_unverified WHERE source_id=? AND account_id=? AND trade_id=?').get(source,account,trade);
}
// Only actual REST response legs can clear stream provenance; a later
// correction is REST-authoritative. Merely rereading local storage cannot.
export function verifyStreamLegs(db:Db,source:string,legs:ProjectXTradeLeg[]){
 setup(db);const del=db.prepare('DELETE FROM projectx_stream_unverified WHERE source_id=? AND account_id=? AND trade_id=?');
 for(const leg of legs)del.run(source,leg.accountId,leg.id);
}
export function clearStreamImport(db:Db,source:string){
 setup(db);db.prepare('DELETE FROM projectx_stream_unverified WHERE source_id=?').run(source);invalidateStreamImport(db,source);
}
// Conservative first ingestion path: append new, complete, ordered legs to
// a reconciled baseline. Existing IDs/corrections, missing costs, uncertain
// history, and CSV matching remain on the authoritative reconciliation path.
// Never rewrite or delete existing journal rows from an unconfirmed event.
export function appendStreamTrade(db:Db,owner:string,source:string,leg:ProjectXTradeLeg):boolean{
 try{
  const m=metadata(db,source);if(!m||m.owner!==owner||!streamBaselineReady(db,source)||m.auto_sync_started_at||leg.voided||leg.fees===null)return false;
  const settings=parse(m.account_settings),selected=parse(m.selected_accounts),copy=parse(m.copytrade_config),overrides=parse(m.reinstated_order_keys)??[];
  const accounts=copy?[copy.leadAccountId]:selected;
  if(!Array.isArray(accounts)||!accounts.includes(leg.accountId)||!settings||!Array.isArray(overrides)||!overrides.every((x:unknown)=>typeof x==='string'))return false;
  const scale=copy?.multiplier??1;if(!Number.isFinite(scale)||scale<=0)return false;
  // CSV-first/API-first linking requires its separate reconciliation contract.
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='topstep_csv_journals'").get()&&db.prepare('SELECT 1 FROM topstep_csv_journals WHERE user_id=? LIMIT 1').get(owner))return false;
  const count=(db.prepare('SELECT count(*) AS n FROM projectx_trade_legs WHERE broker_connection_id=?').get(source) as {n:number}).n;
  if(count>=10000)return false;
  const existing=db.prepare('SELECT raw_json FROM projectx_trade_legs WHERE broker_connection_id=? AND account_id=? AND trade_id=?').get(source,leg.accountId,leg.id) as {raw_json:string}|undefined;
  if(existing){
   const stored=normalizeProjectXTradeLeg(parse(existing.raw_json),new Set([leg.accountId]));
   return !!stored&&JSON.stringify({...stored,creationTimestamp:new Date(stored.creationTimestamp).toISOString()})===JSON.stringify({...leg,creationTimestamp:new Date(leg.creationTimestamp).toISOString()});
  }
  const latest=db.prepare('SELECT raw_json FROM projectx_trade_legs WHERE broker_connection_id=? AND account_id=? AND contract_id=? ORDER BY creation_timestamp DESC,trade_id DESC LIMIT 1').get(source,leg.accountId,leg.contractId) as {raw_json:string}|undefined;
  const last=latest&&normalizeProjectXTradeLeg(parse(latest.raw_json),new Set([leg.accountId]));
  if(latest&&(!last||Date.parse(leg.creationTimestamp)<Date.parse(last.creationTimestamp)||Date.parse(leg.creationTimestamp)===Date.parse(last.creationTimestamp)&&leg.id<=last.id))return false;
  const account=settings[String(leg.accountId)];
  if(!account||!['evaluation','xfa','live_funded','other'].includes(account.type)||typeof account.accountName!=='string'||!account.accountName.trim()||account.type==='live_funded'&&leg.fillId===null)return false;
  const contract=/^CON\.F\.US\.([A-Z0-9]+)\.[A-Z][0-9]+$/.exec(leg.contractId);if(!contract)return false;
  const names=new Map<number,string>();
  for(const [id,s] of Object.entries(settings) as [string,any][])if(s&&typeof s.accountName==='string')names.set(Number(id),s.displayName?.trim()||s.accountName);
  // Use the same raw-leg identity, reconstruction and position writer as
  // REST. Append-only mode rolls back on ambiguity or a changed old row.
  return db.transaction(()=>{
   const result=reconcileProjectXHistory(db,owner,source,[leg],names,{[leg.contractId]:contract[1]},scale,!!m.is_eval,accounts,new Set(overrides),settings,true);
   if(result.warnings.length)throw Error('Stream reconstruction incomplete');
   db.prepare('INSERT OR IGNORE INTO projectx_stream_unverified VALUES(?,?,?)').run(source,leg.accountId,leg.id);
   if(result.newTradesImported)db.prepare('UPDATE projectx_stream_import_state SET revision=revision+1 WHERE source_id=?').run(source);
   return true;
  })();
 }catch{return false;}
}
