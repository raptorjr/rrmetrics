import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {readAccount,projection,journalId,recordKey,sameProjection,type Payload,type JournalRow,type Account} from './GenericCsvImport';
import {genericAvailability} from './CsvImportAvailability';
const provider='generic',format='completed-trade',adapterVersion='generic-completed-v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const invalid=()=>Error('Stored Generic CSV history or journal differs from its original evidence. Review the account before changing history.');
type Batch={id:string;filename:string;format:string;status:'active'|'excluded';byte_count:number;content_sha256:string;normalized_sha256:string;mapping_sha256:string;adapter_version:string;source_row_count:number;imported_at:string;excluded_at:string|null};
type Version={id:string;record_key:string;payload_sha256:string;payload_json:string;protected_pre_provenance:number};
type Member={batch_id:string;source_record_version_id:string;source_row:number};
function accountFor(db:Db,user:string,id:unknown){
 const account=typeof id==='string'&&uuid.test(id)?readAccount(db,user,id):undefined;
 if(!account)throw Error('Select an existing Generic CSV account.');
 return account;
}
function batchesFor(db:Db,user:string,id:string){
 const batches=db.prepare(`SELECT id,filename,format,status,byte_count,content_sha256,normalized_sha256,mapping_sha256,adapter_version,
   source_row_count,imported_at,excluded_at FROM csv_import_batches WHERE user_id=? AND provider=? AND source_account_key=? ORDER BY imported_at DESC,id LIMIT 5001`)
  .all(user,provider,id) as Batch[];
 if(batches.length>5000||batches.some(b=>b.format!==format||b.adapter_version!==adapterVersion))throw invalid();
 return batches;
}
export function listGenericBatches(db:Db,user:string,accountId:unknown){
 const account=accountFor(db,user,accountId);
 return {profile:user,accountId:account.id,batches:batchesFor(db,user,account.id).map(b=>({id:b.id,filename:b.filename,status:b.status,
  sourceRows:b.source_row_count,byteCount:b.byte_count,contentSha256:b.content_sha256,importedAt:b.imported_at,excludedAt:b.excluded_at}))};
}
// The same provenance and journal integrity checks protect file actions,
// account renames, and removal. No identity or matching semantics change.
function verifiedHistory(db:Db,user:string,account:Account,batches:Batch[]){
 const scope=[user,provider,account.id,format];
  const stats=db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(CAST(payload_json AS BLOB))),0) AS bytes
   FROM csv_source_record_versions WHERE user_id=? AND provider=? AND source_account_key=? AND format=?`).get(...scope) as {count:number;bytes:number};
  if(stats.count>50000||stats.bytes>64*1024*1024)throw invalid();
  const versions=db.prepare(`SELECT id,record_key,payload_sha256,payload_json,protected_pre_provenance FROM csv_source_record_versions
   WHERE user_id=? AND provider=? AND source_account_key=? AND format=? ORDER BY record_key,id`).all(...scope) as Version[];
  const byId=new Map<string,{v:Version;t:Payload}>(),keys=new Set<string>();
  for(const v of versions){
   const t=JSON.parse(v.payload_json) as Payload;
   if(v.protected_pre_provenance||sha(v.payload_json)!==v.payload_sha256||recordKey(t)!==v.record_key||
      t.currency!==account.currency_code||keys.has(v.record_key))throw invalid();
   keys.add(v.record_key);byId.set(v.id,{v,t});
  }
  const members=db.prepare(`SELECT batch_id,source_record_version_id,source_row FROM csv_batch_records
   WHERE user_id=? AND provider=? AND source_account_key=? AND format=? ORDER BY batch_id,source_row LIMIT 250001`).all(...scope) as Member[];
  if(members.length>250000)throw invalid();
  const group=new Map<string,Member[]>(),knownBatches=new Set(batches.map(b=>b.id));
  for(const m of members){
   if(!knownBatches.has(m.batch_id)||!byId.has(m.source_record_version_id))throw invalid();
   const list=group.get(m.batch_id)??[];list.push(m);group.set(m.batch_id,list);
  }
  const active=new Set<string>(),all=new Set<string>();
  for(const b of batches){
   const list=group.get(b.id)??[];
   if(list.length!==b.source_row_count||list.some((m,i)=>m.source_row!==i+2)||
      hash(list.map(m=>[m.source_row,byId.get(m.source_record_version_id)!.v.payload_sha256]))!==b.normalized_sha256)throw invalid();
   const before=b.status==='active';
   for(const m of list){all.add(m.source_record_version_id);if(before)active.add(m.source_record_version_id);}
  }
  if(all.size!==versions.length)throw invalid();
  const rows=db.prepare(`SELECT id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions,currency_code,
   account,tradovate_source,broker_connection_id,projectx_source,projectx_trade_id,csv_test_account_id
   FROM trades WHERE user_id=? AND id LIKE ? ORDER BY id LIMIT 50001`).all(user,'gcsv:'+account.id+':%') as JournalRow[];
  const journal=new Map(rows.map(r=>[r.id,r]));
  if(rows.length!==active.size)throw invalid();
  for(const v of active){
   const {v:version,t}=byId.get(v)!;const id=journalId(account.id,version.record_key);
   if(!sameProjection(journal.get(id),projection(id,account,t)))throw invalid();
  }
 return {versions,members,byId,group,active,rows};
}
function assertUnprotected(db:Db,user:string,account:Account,byId:ReturnType<typeof verifiedHistory>['byId'],selected:Iterable<string>,message:string){
  // Do not delete user edits, tags, annotations, or evidence attached by a
  // different importer. A source-provided note that is unchanged is not an edit.
  const protectedRow=db.prepare(`SELECT 1 FROM trades t WHERE t.user_id=? AND t.id=? AND
   (t.comments<>? OR t.is_eval<>0 OR t.screenshot IS NOT NULL OR t.image_attachments<>'[]' OR
    EXISTS(SELECT 1 FROM trade_tags WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM trade_rule_checks WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM tradezella_imported_trades WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM csv_projectx_position_aliases WHERE journal_trade_id=t.id))`);
  for(const v of selected){
   const {v:version,t}=byId.get(v)!;
   if(protectedRow.get(user,journalId(account.id,version.record_key),t.notes??''))throw Error(message);
  }
}
export function changeGenericBatch(db:Db,user:string,batchId:string,body:any,apply=false){
 if(body?.profile!==user||!uuid.test(batchId)||!['exclude','restore'].includes(body.action))throw Error('Select a valid file action.');
 return db.transaction(()=>{
  if(!genericAvailability(db,user).enabled)throw Error('Enable Generic CSV import in provider settings first.');
  const account=accountFor(db,user,body.accountId),batches=batchesFor(db,user,account.id);
  const selected=batches.find(b=>b.id===batchId),exclude=body.action==='exclude';
  if(!selected||selected.status!==(exclude?'active':'excluded'))throw Error('File status changed or file not found. Refresh history.');
  const {versions,members,byId,group,active,rows}=verifiedHistory(db,user,account,batches);
  const next=new Set<string>();
  for(const b of batches)if(b.id===batchId?!exclude:b.status==='active')
   for(const m of group.get(b.id)??[])next.add(m.source_record_version_id);
  const removed=[...active].filter(v=>!next.has(v)),restored=[...next].filter(v=>!active.has(v));
  assertUnprotected(db,user,account,byId,removed,'This file is the only support for a trade with journal edits, annotations or other import evidence. Nothing removed.');
  const token=hash([user,account,body.action,batchId,batches,versions.map(v=>[v.id,v.record_key,v.payload_sha256]),members,rows]);
  const result={profile:user,accountId:account.id,batchId,action:body.action,filename:selected.filename,
   removedTrades:removed.length,restoredTrades:restored.length,retainedTrades:active.size-removed.length,token};
  if(!apply)return result;
  if(body.token!==token)throw Error('File history changed. Review the latest preview before saving.');
  const remove=db.prepare("DELETE FROM trades WHERE user_id=? AND id=? AND tradovate_source='generic-csv'");
  for(const v of removed){
   const version=byId.get(v)!.v;
   if(remove.run(user,journalId(account.id,version.record_key)).changes!==1)throw invalid();
  }
  const insert=db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,
   fees,commissions,currency_code,account,tradovate_source,comments) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for(const v of restored){
   const {v:version,t}=byId.get(v)!,p=projection(journalId(account.id,version.record_key),account,t);
   insert.run(p.id,user,p.ticker,p.enter_time,p.exit_time,p.enter_price,p.exit_price,p.quantity,p.manual_pl,p.gross_pl,
    p.fees,p.commissions,p.currency_code,p.account,p.tradovate_source,t.notes??'');
  }
  const status=exclude?'excluded':'active';
  if(db.prepare(`UPDATE csv_import_batches SET status=?,excluded_at=? WHERE id=? AND user_id=? AND provider=? AND source_account_key=? AND status=?`)
   .run(status,exclude?new Date().toISOString():null,batchId,user,provider,account.id,selected.status).changes!==1)throw invalid();
  return {...result,saved:true,status};
 }).immediate();
}


// Account-wide operations only affect verified Generic CSV rows. Other
// providers, manual trades, reusable formats and original disk files are
// never selected by display name or deleted.
export function changeGenericAccount(db:Db,user:string,id:string,body:any,apply=false){
 if(body?.profile!==user||!['rename','remove'].includes(body.action))throw Error('Select a valid Generic CSV account action.');
 return db.transaction(()=>{
  if(!genericAvailability(db,user).enabled)throw Error('Enable Generic CSV import first.');
  const account=accountFor(db,user,id),rename=body.action==='rename';
  const name=rename?body.name:account.name;
  if(typeof name!=='string'||name!==name.trim()||!name.length||name.length>250||/[\x00-\x1f\x7f]/.test(name)||rename&&name===account.name)
   throw Error('Enter a different valid account name (up to 250 characters).');
  const batches=batchesFor(db,user,id),{versions,members,byId,active,rows}=verifiedHistory(db,user,account,batches);
  // A foreign format or stray record version in the account scope cannot be
  // silently discarded. All active journal rows must have proven membership.
  if(db.prepare("SELECT 1 FROM csv_source_record_versions WHERE user_id=? AND provider='generic' AND source_account_key=? AND format<>? LIMIT 1").get(user,id,format)||
     db.prepare("SELECT 1 FROM csv_batch_records WHERE user_id=? AND provider='generic' AND source_account_key=? AND format<>? LIMIT 1").get(user,id,format))throw invalid();
  const independent=db.prepare(`SELECT 1 FROM trades t WHERE t.user_id=? AND t.id=? AND
   (t.tradovate_order_id IS NOT NULL OR
    EXISTS(SELECT 1 FROM tradezella_imported_trades WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM csv_projectx_position_aliases WHERE journal_trade_id=t.id))`);
  for(const row of rows)if(independent.get(user,row.id))throw Error('This account has trades with independent import evidence. Nothing changed.');
  if(!rename)assertUnprotected(db,user,account,byId,active,'This account has trades with journal edits, annotations, tags or other import evidence. Nothing removed.');
  const watch=db.prepare("SELECT mode FROM csv_folder_watches WHERE user_id=? AND provider='generic' AND source_account_key=?").get(user,id) as {mode:string}|undefined;
  // Never materialize pending CSV payloads in the preview. Their metadata and
  // original-byte digest are enough to bind the exact scoped queue.
  const pending=db.prepare(`SELECT content_sha256,filename,byte_count,status,kind,message,updated_at
   FROM csv_folder_pending_files WHERE user_id=? AND provider='generic' AND source_account_key=? ORDER BY content_sha256 LIMIT 5401`).all(user,id) as {status:string}[];
  if(pending.length>5400)throw invalid();
  const sourceAccountName=account.source_account_name??account.name;
  const token=hash([user,account,body.action,name,batches,versions.map(v=>[v.id,v.record_key,v.payload_sha256]),members,rows,watch?.mode??null,pending]);
  const result={profile:user,accountId:id,action:body.action,oldName:account.name,name,sourceAccountName,
   tradeCount:rows.length,activeFiles:batches.filter(b=>b.status==='active').length,removedFiles:batches.filter(b=>b.status==='excluded').length,
   pendingFiles:pending.filter(p=>p.status!=='ignored').length,ignoredFiles:pending.filter(p=>p.status==='ignored').length,token};
  if(!apply)return result;
  if(body.token!==token)throw Error('Account preview changed. Reload and review before saving.');
  if(rename){
   if(db.prepare("UPDATE csv_generic_accounts SET name=?,source_account_name=? WHERE user_id=? AND id=?").run(name,sourceAccountName,user,id).changes!==1)throw invalid();
   const update=db.prepare("UPDATE trades SET account=? WHERE user_id=? AND id=? AND tradovate_source='generic-csv'");
   for(const row of rows)if(update.run(name,user,row.id).changes!==1)throw invalid();
  }else{
   const remove=db.prepare("DELETE FROM trades WHERE user_id=? AND id=? AND tradovate_source='generic-csv'");
   for(const row of rows)if(remove.run(user,row.id).changes!==1)throw invalid();
   if(db.prepare("DELETE FROM csv_import_batches WHERE user_id=? AND provider='generic' AND source_account_key=?").run(user,id).changes!==batches.length)throw invalid();
   if(db.prepare("DELETE FROM csv_source_record_versions WHERE user_id=? AND provider='generic' AND source_account_key=? AND format=?").run(user,id,format).changes!==versions.length)throw invalid();
   // Deleting the watch cascades only its own pending/ignored file entries and
   // revokes the browser lease. Directory handles and original files are not touched.
   db.prepare("DELETE FROM csv_folder_watches WHERE user_id=? AND provider='generic' AND source_account_key=?").run(user,id);
   if(db.prepare("DELETE FROM csv_generic_accounts WHERE user_id=? AND id=?").run(user,id).changes!==1)throw invalid();
  }
  return {...result,saved:true};
 }).immediate();
}
