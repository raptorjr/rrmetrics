import {joinMovedTradeZella} from './TradeZellaMove';
import type {Db} from '../db/connection';
import {findOverlaps,savedOverlapChoices,saveOverlapChoice,skippedIds} from './GenericCsvOverlap';
import {readAccount,requireEnabled,type Account} from './GenericCsvImport';
import {loadLedger,journalWriter,adapterVersion,hash,projection,journalId,detailsKey,sameProjection} from './GenericCsvLedger';
const provider='generic',format='completed-trade';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const invalid=()=>Error('Stored Generic CSV history is inconsistent. Review the account before changing history.');
type Batch={id:string;filename:string;format:string;status:'active'|'excluded';byte_count:number;content_sha256:string;normalized_sha256:string;mapping_sha256:string;adapter_version:string;source_row_count:number;imported_at:string;excluded_at:string|null};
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
// Never delete owner edits, tags, annotations, or evidence attached by another
// importer. A source-provided note that is unchanged is not an edit. Rows the
// owner already deleted have nothing left to protect.
function protectedTickers(db:Db,user:string,account:Account,ledger:ReturnType<typeof loadLedger>,keys:Iterable<string>){
  const protectedRow=db.prepare(`SELECT 1 FROM trades t WHERE t.user_id=? AND t.id=? AND
   (t.comments<>? OR t.is_eval<>0 OR t.screenshot IS NOT NULL OR t.image_attachments<>'[]' OR
    EXISTS(SELECT 1 FROM trade_tags WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM trade_rule_checks WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM tradezella_imported_trades WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM csv_projectx_position_aliases WHERE journal_trade_id=t.id))`);
  const found=new Map<string,string>();
  for(const key of keys){
   const {t}=ledger.byId.get(ledger.current.get(key)!)!,id=journalId(account.id,key),row=ledger.journal.get(id);
   if(row&&(!sameProjection(row,projection(id,account,t))||protectedRow.get(user,id,t.notes??'')))found.set(key,row.ticker);
  }
  return found;
}
function assertUnprotected(db:Db,user:string,account:Account,ledger:ReturnType<typeof loadLedger>,keys:Iterable<string>,subject:string){
  const found=[...protectedTickers(db,user,account,ledger,keys).values()];
  if(found.length)throw Error(`${subject} ${found.length} ${found.length===1?'trade':'trades'} (${[...new Set(found)].slice(0,5).join(', ')}) with journal edits, annotations, tags or other import evidence. Remove those annotations, or delete the affected trades in the journal, then try again. Nothing removed.`);
}
/**
 * Trades this account shares with other accounts. "skip" removes this account's
 * copies, except ones with owner notes or edits; "separate" adds the ones that
 * were left out. Both answers also apply to later imports.
 */
export function changeGenericOverlap(db:Db,user:string,id:string,body?:any){
 if(body&&body.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  const plan=()=>{
   const account=accountFor(db,user,id),ledger=loadLedger(db,user,account),choices=savedOverlapChoices(db,user,id);
   const keys=new Map([...ledger.current.keys()].map(key=>[journalId(id,key),key]));
   const found=findOverlaps(db,user,id,[...ledger.current].map(([key,versionId])=>projection(journalId(id,key),account,ledger.byId.get(versionId)!.t)));
   return {account,ledger,keys,found,overlaps:found.map(o=>({key:o.key,name:o.name,choice:choices.get(o.key)??null,
    present:o.ids.filter(row=>ledger.journal.has(row)).length,missing:o.ids.filter(row=>!ledger.journal.has(row)).length}))};
  };
  const {account,ledger,keys,found,overlaps}=plan();
  if(!body)return {profile:user,accountId:id,overlaps};
  requireEnabled(db,user,account.provider_key);
  const overlap=found.find(o=>o.key===body.key),shown=overlaps.find(o=>o.key===body.key);
  if(!overlap||!shown||shown.present!==body.present||shown.missing!==body.missing||!['separate','skip'].includes(body.choice))throw Error('The shared trades changed. Reload and review.');
  let changed=0,kept=0;
  if(body.choice==='skip'){
   const present=overlap.ids.filter(row=>ledger.journal.has(row)),guarded=protectedTickers(db,user,account,ledger,present.map(row=>keys.get(row)!));
   const remove=db.prepare("DELETE FROM trades WHERE user_id=? AND id=? AND tradovate_source='generic-csv'");
   for(const row of present){
    if(guarded.has(keys.get(row)!)){kept++;continue;}
    if(remove.run(user,row).changes!==1)throw invalid();
    changed++;
   }
  }else{
   const write=journalWriter(db,user);
   for(const row of overlap.ids)if(!ledger.journal.has(row)){
    const {t}=ledger.byId.get(ledger.current.get(keys.get(row)!)!)!;
    write.insert(projection(row,account,t),t.notes);changed++;
   }
  }
  saveOverlapChoice(db,user,id,body.key,body.choice);
  return {profile:user,accountId:id,changed,kept,overlaps:plan().overlaps,saved:true};
 }).immediate();
}
export function changeGenericBatch(db:Db,user:string,batchId:string,body:any,apply=false){
 if(body?.profile!==user||!uuid.test(batchId)||!['exclude','restore'].includes(body.action))throw Error('Select a valid file action.');
 return db.transaction(()=>{
  const account=accountFor(db,user,body.accountId);
  requireEnabled(db,user,account.provider_key);
  const batches=batchesFor(db,user,account.id);
  const selected=batches.find(b=>b.id===batchId),exclude=body.action==='exclude';
  if(!selected||selected.status!==(exclude?'active':'excluded'))throw Error('File status changed or file not found. Refresh history.');
  const ledger=loadLedger(db,user,account),{current,byId,journal}=ledger;
  const next=ledger.currentFor(b=>b.id===batchId?!exclude:b.status==='active');
  const removed=[...current.keys()].filter(key=>!next.has(key)),returning=[...next.keys()].filter(key=>!current.has(key));
  // Trades the owner leaves to another account do not come back with their file.
  const skip=skippedIds(findOverlaps(db,user,account.id,returning.map(key=>projection(journalId(account.id,key),account,byId.get(next.get(key)!)!.t))),savedOverlapChoices(db,user,account.id));
  const restored=returning.filter(key=>!skip.has(journalId(account.id,key)));
  assertUnprotected(db,user,account,ledger,removed,'This file is the only support for');
  // Another version of a trade can now apply. Edited and deleted rows stay as they are.
  const updated=[...next].filter(([key,versionId])=>{
   const before=current.get(key);
   if(!before||before===versionId)return false;
   const id=journalId(account.id,key),old=byId.get(before)!.t;
   return detailsKey(old)!==detailsKey(byId.get(versionId)!.t)&&sameProjection(journal.get(id),projection(id,account,old));
  });
  const present=removed.map(key=>journalId(account.id,key)).filter(id=>journal.has(id));
  const token=hash([user,account,body.action,batchId,ledger.fingerprint,[...skip]]);
  const result={profile:user,accountId:account.id,batchId,action:body.action,filename:selected.filename,
   removedTrades:present.length,restoredTrades:restored.length,updatedTrades:updated.length,retainedTrades:journal.size-present.length,token};
  if(!apply)return result;
  if(body.token!==token)throw Error('File history changed. Review the latest preview before saving.');
  const remove=db.prepare("DELETE FROM trades WHERE user_id=? AND id=? AND tradovate_source='generic-csv'"),write=journalWriter(db,user);
  for(const id of present)if(remove.run(user,id).changes!==1)throw invalid();
  for(const key of restored){const {t}=byId.get(next.get(key)!)!;write.insert(projection(journalId(account.id,key),account,t),t.notes);}
  for(const [key,versionId] of updated)write.update(projection(journalId(account.id,key),account,byId.get(versionId)!.t));
  for(const [key,versionId] of next){
   const before=current.get(key),row=journal.get(journalId(account.id,key));
   if(before&&row)write.refreshNote(row,byId.get(before)!.t.notes,byId.get(versionId)!.t.notes);
  }
  const status=exclude?'excluded':'active';
  if(db.prepare(`UPDATE csv_import_batches SET status=?,excluded_at=? WHERE id=? AND user_id=? AND provider=? AND source_account_key=? AND status=?`)
   .run(status,exclude?new Date().toISOString():null,batchId,user,provider,account.id,selected.status).changes!==1)throw invalid();
  if(status==='active')joinMovedTradeZella(db,user);
  return {...result,saved:true,status};
 }).immediate();
}


// Account-wide operations only affect verified Generic CSV rows. Other
// providers, manual trades, reusable formats and original disk files are
// never selected by display name or deleted.
export function changeGenericAccount(db:Db,user:string,id:string,body:any,apply=false){
 if(body?.profile!==user||!['rename','remove'].includes(body.action))throw Error('Select a valid Generic CSV account action.');
 return db.transaction(()=>{
  const account=accountFor(db,user,id);
  requireEnabled(db,user,account.provider_key);
  const rename=body.action==='rename';
  const name=rename?body.name:account.name;
  if(typeof name!=='string'||name!==name.trim()||!name.length||name.length>250||/[\x00-\x1f\x7f]/.test(name)||rename&&name===account.name)
   throw Error('Enter a different valid account name (up to 250 characters).');
  const batches=batchesFor(db,user,id),ledger=loadLedger(db,user,account),{versions,rows}=ledger;
  const independent=db.prepare(`SELECT 1 FROM trades t WHERE t.user_id=? AND t.id=? AND
   (t.tradovate_order_id IS NOT NULL OR
    EXISTS(SELECT 1 FROM tradezella_imported_trades WHERE trade_id=t.id) OR
    EXISTS(SELECT 1 FROM csv_projectx_position_aliases WHERE journal_trade_id=t.id))`);
  for(const row of rows)if(independent.get(user,row.id))throw Error('This account has trades with independent import evidence. Nothing changed.');
  if(!rename)assertUnprotected(db,user,account,ledger,ledger.current.keys(),'This account has');
  const watch=db.prepare("SELECT mode FROM csv_folder_watches WHERE user_id=? AND provider='generic' AND source_account_key=?").get(user,id) as {mode:string}|undefined;
  // Never materialize pending CSV payloads in the preview. Their metadata and
  // original-byte digest are enough to bind the exact scoped queue.
  const pending=db.prepare(`SELECT content_sha256,filename,byte_count,status,kind,message,updated_at
   FROM csv_folder_pending_files WHERE user_id=? AND provider='generic' AND source_account_key=? ORDER BY content_sha256 LIMIT 5401`).all(user,id) as {status:string}[];
  if(pending.length>5400)throw invalid();
  const sourceAccountName=account.source_account_name??account.name;
  const token=hash([user,account,body.action,name,ledger.fingerprint,watch?.mode??null,pending]);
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
