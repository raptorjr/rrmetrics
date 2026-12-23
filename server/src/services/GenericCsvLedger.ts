import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import type {CompleteGenericTrade} from './GenericCsvSource';

// Read model shared by import, file history and account management: verified
// file evidence, the version that currently applies to each trade, and the
// journal rows. A journal row that differs from its evidence is an owner edit
// and a missing row is an owner deletion. Neither is corruption.
export const adapterVersion='generic-completed-v1';
const provider='generic',format='completed-trade';
export const MAX_RECORDS=50000,MAX_BATCHES=5000,MAX_MEMBERSHIPS=250000,MAX_EVIDENCE=64*1024*1024;
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
export const hash=(v:unknown)=>sha(JSON.stringify(v));
export type Payload=Omit<CompleteGenericTrade,'row'>;
export type LedgerAccount={id:string;name:string;currency_code:string};
export type Batch={id:string;format:string;filename:string;status:'active'|'excluded';content_sha256:string;byte_count:number;normalized_sha256:string;mapping_sha256:string;adapter_version:string;source_row_count:number;imported_at:string};
export type Version={id:string;record_key:string;payload_json:string;payload_sha256:string;protected_pre_provenance:number};
type Member={batch_id:string;source_record_version_id:string;source_row:number};
export type JournalRow={id:string;ticker:string;enter_time:string;exit_time:string;enter_price:number;exit_price:number;quantity:number;manual_pl:number;gross_pl:number;fees:number;commissions:number;currency_code:string;account:string;tradovate_source:string;broker_connection_id:string|null;projectx_source:string|null;projectx_trade_id:string|null;csv_test_account_id:string|null;comments:string};
export type Projection=Omit<JournalRow,'comments'>;
export const projection=(id:string,account:{name:string},t:Payload):Projection=>({
 id,ticker:t.instrument,enter_time:t.entryTime,exit_time:t.exitTime,enter_price:t.entryPrice,exit_price:t.exitPrice,
 quantity:t.direction==='Short'?-t.quantity:t.quantity,manual_pl:t.net,gross_pl:t.gross,fees:t.fees,commissions:t.commissions,
 currency_code:t.currency,account:account.name,tradovate_source:'generic-csv',broker_connection_id:null,projectx_source:null,projectx_trade_id:null,csv_test_account_id:null
});
export const journalId=(accountId:string,key:string)=>'gcsv:'+accountId+':'+sha(key);
export const detailsKey=(t:Payload)=>hash([t.instrument,t.entryTime,t.exitTime,t.entryPrice,t.exitPrice,t.quantity,t.direction,t.gross,t.net,t.fees,t.commissions,t.totalCost,t.currency]);
// The execution itself, without P/L or costs. A broker correction or a changed
// rate cannot turn the same ID-less execution into a new trade.
export const executionKey=(t:Payload)=>hash([t.instrument,t.entryTime,t.exitTime,t.entryPrice,t.exitPrice,t.quantity,t.direction]);
export const recordKey=(t:Payload)=>t.tradeId?'id:'+hash(t.tradeId):'details:'+detailsKey(t);
export const sameProjection=(actual:JournalRow|undefined,expected:Projection)=>!!actual&&Object.entries(expected).every(([key,value])=>actual[key as keyof JournalRow]===value);
const corrupt=()=>Error('Stored Generic CSV file evidence is inconsistent. No changes saved.');

export function loadLedger(db:Db,user:string,account:LedgerAccount){
 const scope=[user,provider,account.id,format];
 for(const table of ['csv_source_record_versions','csv_batch_records','csv_import_batches'])
  if(db.prepare(`SELECT 1 FROM ${table} WHERE user_id=? AND provider=? AND source_account_key=? AND format<>? LIMIT 1`).get(...scope))throw corrupt();
 // Bound previously accepted data before materializing it.
 const stats=db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(CAST(payload_json AS BLOB))),0) AS bytes
  FROM csv_source_record_versions WHERE user_id=? AND provider=? AND source_account_key=? AND format=?`).get(...scope) as {count:number;bytes:number};
 if(stats.count>MAX_RECORDS||stats.bytes>MAX_EVIDENCE)throw corrupt();
 // Oldest first: the most recently imported active file decides a trade's version.
 const batches=db.prepare(`SELECT id,format,filename,status,content_sha256,byte_count,normalized_sha256,mapping_sha256,adapter_version,source_row_count,imported_at
  FROM csv_import_batches WHERE user_id=? AND provider=? AND source_account_key=? AND format=? ORDER BY imported_at,rowid LIMIT ?`).all(...scope,MAX_BATCHES+1) as Batch[];
 if(batches.length>MAX_BATCHES||batches.some(b=>b.adapter_version!==adapterVersion))throw corrupt();
 const versions=db.prepare(`SELECT id,record_key,payload_json,payload_sha256,protected_pre_provenance FROM csv_source_record_versions
  WHERE user_id=? AND provider=? AND source_account_key=? AND format=? ORDER BY rowid`).all(...scope) as Version[];
 const byId=new Map<string,{v:Version;t:Payload}>(),executions=new Map<string,string>();
 for(const v of versions){
  const t=JSON.parse(v.payload_json) as Payload;
  if(v.protected_pre_provenance||sha(v.payload_json)!==v.payload_sha256||t.currency!==account.currency_code)throw corrupt();
  if(t.tradeId){if(v.record_key!==recordKey(t))throw corrupt();}
  else{
   // An ID-less key names the first observation. Later versions of that trade
   // may have other costs, never another execution.
   const execution=executionKey(t),known=executions.get(v.record_key);
   if(!/^details:[0-9a-f]{64}(?:#\d+)?$/.test(v.record_key)||known&&known!==execution)throw corrupt();
   executions.set(v.record_key,execution);
  }
  byId.set(v.id,{v,t});
 }
 const members=db.prepare(`SELECT batch_id,source_record_version_id,source_row FROM csv_batch_records
  WHERE user_id=? AND provider=? AND source_account_key=? AND format=? ORDER BY batch_id,source_row LIMIT ?`).all(...scope,MAX_MEMBERSHIPS+1) as Member[];
 if(members.length>MAX_MEMBERSHIPS)throw corrupt();
 const group=new Map<string,Member[]>(batches.map(b=>[b.id,[]])),used=new Set<string>();
 for(const m of members){
  const list=group.get(m.batch_id);
  if(!list||!byId.has(m.source_record_version_id))throw corrupt();
  list.push(m);used.add(m.source_record_version_id);
 }
 if(used.size!==versions.length)throw corrupt();
 for(const b of batches){
  const list=group.get(b.id)!;
  if(list.length!==b.source_row_count||list.some((m,i)=>m.source_row!==i+2)||
     hash(list.map(m=>[m.source_row,byId.get(m.source_record_version_id)!.v.payload_sha256]))!==b.normalized_sha256)throw corrupt();
 }
 const currentFor=(active:(b:Batch)=>boolean)=>{
  const result=new Map<string,string>();
  for(const b of batches)if(active(b))for(const m of group.get(b.id)!)result.set(byId.get(m.source_record_version_id)!.v.record_key,m.source_record_version_id);
  return result;
 };
 const current=currentFor(b=>b.status==='active');
 const rows=db.prepare(`SELECT id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions,
  currency_code,account,tradovate_source,broker_connection_id,projectx_source,projectx_trade_id,csv_test_account_id,comments
  FROM trades WHERE user_id=? AND id LIKE ? ORDER BY id LIMIT ?`).all(user,'gcsv:'+account.id+':%',MAX_RECORDS+1) as JournalRow[];
 const expected=new Set([...current.keys()].map(key=>journalId(account.id,key)));
 if(rows.length>MAX_RECORDS||rows.some(row=>!expected.has(row.id)))throw corrupt();
 const journal=new Map(rows.map(row=>[row.id,row]));
 return {stats,batches,versions,members,byId,group,current,currentFor,rows,journal,
  fingerprint:[batches,versions.map(v=>[v.id,v.record_key,v.payload_sha256]),members,rows]};
}
const COLUMNS=['ticker','enter_time','exit_time','enter_price','exit_price','quantity','manual_pl','gross_pl','fees','commissions','currency_code','account','tradovate_source'] as const;
export function journalWriter(db:Db,user:string){
 const insert=db.prepare(`INSERT INTO trades(id,user_id,comments,${COLUMNS.join(',')}) VALUES(?,?,?,${COLUMNS.map(()=>'?').join(',')})`);
 const update=db.prepare(`UPDATE trades SET ${COLUMNS.map(c=>c+'=?').join(',')} WHERE id=? AND user_id=? AND tradovate_source='generic-csv'`);
 const note=db.prepare("UPDATE trades SET comments=? WHERE id=? AND user_id=? AND tradovate_source='generic-csv'");
 return {
  insert:(p:Projection,notes:string|null)=>{insert.run(p.id,user,notes??'',...COLUMNS.map(c=>p[c]));},
  // Tags, notes, screenshots and reviews stay on the same journal row.
  update:(p:Projection)=>{if(update.run(...COLUMNS.map(c=>p[c]),p.id,user).changes!==1)throw corrupt();},
  // A note from the export follows the export only while the owner has not changed it.
  refreshNote:(row:JournalRow,before:string|null,after:string|null)=>{
   if(before!==after&&row.comments===(before??''))note.run(after??'',row.id,user);
  }
 };
}
