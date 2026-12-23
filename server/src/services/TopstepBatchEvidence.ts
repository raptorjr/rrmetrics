import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {validRecord} from './CsvTestJournal';
import {provider,adapterVersion,MAX_BATCHES,MAX_MEMBERSHIPS} from './TopstepFileProvenance';

type Row=Record<string,any>;
type Batch={
 id:string;user_id:string;provider:string;source_account_key:string;format:string;filename:string;
 content_sha256:string;byte_count:number;normalized_sha256:string;mapping_sha256:string;
 adapter_version:string;source_row_count:number;status:'active'|'excluded';imported_at:string;excluded_at:string|null;
};
type Version={
 id:string;user_id:string;provider:string;source_account_key:string;format:string;record_key:string;
 payload_sha256:string;payload_json:string;protected_pre_provenance:number;
};
type Member={
 batch_id:string;source_record_version_id:string;user_id:string;provider:string;
 source_account_key:string;format:string;source_row:number;
};
type Journal={records_json:string;links_json:string;settings_json:string;connection_id:string|null;account_id:number|null};
type Action='exclude'|'restore';
const {resolveOrderUpdate}=require('../../../client/utils/topstepCsvAdapter.js') as {
 resolveOrderUpdate:(old:Row,next:Row)=>Row|null;
};
const MAX_RECORDS=50000;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Token framing avoids serializing the entire retained history into one large string.
function fingerprint(parts:unknown[][]){
 const digest=createHash('sha256');
 for(const part of parts){
  digest.update('['+part.length+':');
  for(const item of part){const payload=JSON.stringify(item);digest.update(payload.length+':').update(payload);}
  digest.update(']');
 }
 return digest.digest('hex');
}
const key=(record:Row)=>JSON.stringify([record.format,record.id]);
const invalid=()=>Error('Stored Topstep CSV evidence differs from the recorded import. Review the account before changing file history.');

function scopeFor(user:string,name:string){
 if(typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>250||/[\x00-\x1f]/.test(name))
  throw Error('Select one valid Topstep account.');
 return [user,provider,name];
}
function batchesFor(db:Db,scope:string[]){
 const batches=db.prepare('SELECT * FROM csv_import_batches WHERE user_id=? AND provider=? AND source_account_key=? ORDER BY imported_at,id LIMIT ?')
  .all(...scope,MAX_BATCHES+1) as Batch[];
 if(batches.length>MAX_BATCHES)throw invalid();
 return batches;
}
function metadata(b:Batch){
 return {id:b.id,filename:b.filename,format:b.format,contentSha256:b.content_sha256,byteCount:b.byte_count,
  sourceRows:b.source_row_count,importedAt:b.imported_at,excludedAt:b.excluded_at,status:b.status};
}

/** Only batch metadata for the authenticated, explicitly selected account. */
export function listTopstepBatches(db:Db,user:string,name:string){
 return batchesFor(db,scopeFor(user,name)).map(metadata);
}

// Select one observation using the existing order-update precedence. The
// winner must also be compatible with EVERY surviving observation, not just
// the last one encountered (an earlier conflicting status may be masked by
// a subsequent higher-ranked observation in an ordinary chronological import).
function canonical(versions:Version[],records:Map<string,Row>,active:Set<string>,order:string[]){
 const groups=new Map<string,Row[]>();
 for(const v of versions){
  if(!v.protected_pre_provenance&&!active.has(v.id))continue;
  const record=records.get(v.id)!;
  const k=key(record);
  const group=groups.get(k)??[];
  group.push(record);
  groups.set(k,group);
 }
 if(groups.size>MAX_RECORDS)throw Error('Account exceeds the 50,000 record import limit.');
 const winners=new Map<string,Row>();
 for(const [k,group] of groups){
  let winner=group[0];
  for(const record of group.slice(1)){
   if(JSON.stringify(winner)!==JSON.stringify(record))winner=resolveOrderUpdate(winner,record)??winner;
  }
  const payload=JSON.stringify(winner);
  if(group.some(record=>JSON.stringify(record)!==payload&&resolveOrderUpdate(record,winner)!==winner))
   throw Error('Surviving CSV observations conflict. Review the original exports before changing file history.');
  winners.set(k,winner);
 }
 const result:Row[]=[];
 for(const k of order){
  const record=winners.get(k);
  if(record){result.push(record);winners.delete(k);}
 }
 // Prior keys retain their order. Restored keys have a deterministic order.
 for(const k of [...winners.keys()].sort())result.push(winners.get(k)!);
 return result;
}

/**
 * Internal, read-only evidence plan; not a journal projection or permission
 * to apply. The eventual mutation must re-plan in its immediate transaction,
 * validate journal effects and include those effects in its separate token.
 */
export function planTopstepBatchEvidence(db:Db,user:string,name:string,id:string,action:Action){
 if(typeof id!=='string'||!id.length||id.length>250||!['exclude','restore'].includes(action))
  throw Error('Select a valid CSV file and action.');
 return db.transaction(()=>{
  const scope=scopeFor(user,name);
  const batches=batchesFor(db,scope);
  const selected=batches.find(b=>b.id===id);
  if(!selected)throw Error('CSV file not found for the selected account.');
  if(selected.status!==(action==='exclude'?'active':'excluded'))
   throw Error('CSV file status changed. Select the file again.');
  const prior=db.prepare('SELECT records_json,links_json,settings_json,connection_id,account_id FROM topstep_csv_journals WHERE user_id=? AND source_name=?')
   .get(user,name) as Journal|undefined;
  if(!prior)throw invalid();

  const versions=db.prepare('SELECT * FROM csv_source_record_versions WHERE user_id=? AND provider=? AND source_account_key=? ORDER BY id LIMIT ?')
   .all(...scope,MAX_MEMBERSHIPS+MAX_RECORDS+1) as Version[];
  // Follow the parent batch instead of filtering only redundant member scope
  // columns, so malformed cross-scope membership is rejected even if foreign
  // keys were disabled by an external database editor.
  const members=db.prepare(`SELECT m.* FROM csv_batch_records m JOIN csv_import_batches b ON b.id=m.batch_id
   WHERE b.user_id=? AND b.provider=? AND b.source_account_key=? ORDER BY m.batch_id,m.source_row LIMIT ?`)
   .all(...scope,MAX_MEMBERSHIPS+1) as Member[];
  if(versions.length>MAX_MEMBERSHIPS+MAX_RECORDS||members.length>MAX_MEMBERSHIPS)throw invalid();
  const lookup=new Map(versions.map(v=>[v.id,v]));
  const records=new Map<string,Row>();
  for(const v of versions){
   let record:Row;
   try{record=validRecord(JSON.parse(v.payload_json),name);}catch{throw invalid();}
   if(v.format!==record.format||v.record_key!==record.id||v.payload_json!==JSON.stringify(record)||
     v.payload_sha256!==hash(record)||![0,1].includes(v.protected_pre_provenance))throw invalid();
   records.set(v.id,record);
  }
  const grouped=new Map<string,Member[]>(),used=new Set<string>();
  for(const m of members){
   const v=lookup.get(m.source_record_version_id);
   if(!v||m.user_id!==user||m.provider!==provider||m.source_account_key!==name||m.format!==v.format||
     !Number.isSafeInteger(m.source_row)||m.source_row<2)throw invalid();
   const list=grouped.get(m.batch_id)??[];
   list.push(m);
   grouped.set(m.batch_id,list);
   used.add(v.id);
  }
  if(versions.some(v=>!v.protected_pre_provenance&&!used.has(v.id)))throw invalid();
  const beforeActive=new Set<string>(),afterActive=new Set<string>();
  for(const b of batches){
   const list=grouped.get(b.id)??[];
   if(!list.length||b.source_row_count!==list.length||b.adapter_version!==adapterVersion||
    b.mapping_sha256!==hash([provider,b.format,name])||
    list.some(m=>m.format!==b.format)||
    b.normalized_sha256!==hash(list.map(m=>[m.source_row,lookup.get(m.source_record_version_id)!.payload_sha256]))||
    !['active','excluded'].includes(b.status)||(b.status==='active')!==(b.excluded_at===null))throw invalid();
   const active=b.status==='active';
   const next=b.id===id?action==='restore':active;
   for(const m of list){
    if(active)beforeActive.add(m.source_record_version_id);
    if(next)afterActive.add(m.source_record_version_id);
   }
  }

  let priorRecords:Row[];
  try{
   const parsed=JSON.parse(prior.records_json);
   if(!Array.isArray(parsed)||parsed.length>MAX_RECORDS)throw invalid();
   priorRecords=parsed.map(record=>validRecord(record,name));
   if(JSON.stringify(parsed)!==JSON.stringify(priorRecords))throw invalid();
  }catch{throw invalid();}
  const order=priorRecords.map(key);
  if(new Set(order).size!==order.length)throw invalid();
  const beforeRecords=canonical(versions,records,beforeActive,order);
  if(JSON.stringify(beforeRecords)!==JSON.stringify(priorRecords))throw invalid();
  const afterRecords=canonical(versions,records,afterActive,order);
  const priorByKey=new Map(beforeRecords.map(r=>[key(r),JSON.stringify(r)]));
  const afterByKey=new Map(afterRecords.map(r=>[key(r),JSON.stringify(r)]));
  const removed=beforeRecords.filter(r=>!afterByKey.has(key(r))).length;
  const added=afterRecords.filter(r=>!priorByKey.has(key(r))).length;
  const changed=afterRecords.filter(r=>priorByKey.has(key(r))&&priorByKey.get(key(r))!==JSON.stringify(r)).length;
  const evidenceToken=fingerprint([[scope,id,action,prior],batches,versions,members,beforeRecords,afterRecords]);
  return {batch:metadata(selected),action,beforeRecords,afterRecords,removed,added,changed,evidenceToken};
 })();
}
