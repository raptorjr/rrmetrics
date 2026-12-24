import {joinMovedTradeZella} from './TradeZellaMove';
import {createHash,randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {validRecord} from './CsvTestJournal';
import {importTopstep} from './TopstepJournal';

// Use the identical CSV recognition/normalization and order-update precedence
// as the browser. File evidence identifies observations, never journal trades.
type Row=Record<string,any>;
const {recognize,MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES,MAX_STAGED_SOURCE_ROWS}=require('../../../client/utils/csvImportSandbox.js') as {
 recognize:(text:string,adapters:unknown[],config:Row)=>{format:string;records:Row[]};
 MAX_BYTES:number;MAX_STAGED_BYTES:number;MAX_STAGED_FILES:number;MAX_STAGED_SOURCE_ROWS:number;
};
const {adapters,resolveOrderUpdate}=require('../../../client/utils/topstepCsvAdapter.js') as {
 adapters:unknown[];resolveOrderUpdate:(old:Row,next:Row)=>Row|null;
};
export const provider='topstepx',adapterVersion='topstepx-v1';
export const MAX_BATCHES=5000,MAX_MEMBERSHIPS=250000;
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const hash=(value:unknown)=>sha(JSON.stringify(value));
type Observation={row:number;record:Row;payload:string;digest:string};
type FileEvidence={filename:string;format:string;digest:string;bytes:number;normalized:string;mapping:string;rows:Observation[]};
type StoredBatch={id:string;content_sha256:string;format:string;byte_count:number;normalized_sha256:string;
 mapping_sha256:string;adapter_version:string;source_row_count:number;status:string;excluded_at:string|null};

function filename(name:unknown){
 if(typeof name!=='string'||name.length>4096)throw Error('Invalid CSV file name.');
 return (name.split(/[\\/]/).pop()??'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,255)||'import.csv';
}
function filesFor(body:any,name:string){
 if(!Array.isArray(body.files)||!body.files.length||body.files.length>MAX_STAGED_FILES)
  throw Error('Select the original CSV files and preview again.');
 let totalBytes=0,totalRows=0;
 const files=new Map<string,FileEvidence>(),merged=new Map<string,Row>();
 for(const file of body.files){
  const safeName=filename(file?.name),encoded=file?.base64;
  if(typeof encoded!=='string'||!encoded.length||encoded.length>4*Math.ceil(MAX_BYTES/3)||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw Error('Invalid or oversized CSV file.');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>MAX_BYTES||bytes.toString('base64')!==encoded)throw Error('Invalid or oversized CSV file.');
  totalBytes+=bytes.length;
  if(totalBytes>MAX_STAGED_BYTES)throw Error('Use a smaller CSV batch (maximum 16 MB of original files).');
  const digest=sha(bytes);
  if(files.has(digest))continue;
  const parsed=recognize(new TextDecoder().decode(bytes),adapters,{tradesAccount:name});
  totalRows+=parsed.records.length;
  if(totalRows>MAX_STAGED_SOURCE_ROWS)throw Error('Use a smaller CSV batch (too many source rows).');
  const rows:Observation[]=[];
  for(const [index,r] of parsed.records.entries()){
   if(r.account!==name)continue; // Orders may contain several accounts; retain original logical row numbers.
   const record=validRecord(r,name),payload=JSON.stringify(record);
   rows.push({row:index+2,record,payload,digest:sha(payload)});
   const key=JSON.stringify([record.format,record.id]),old=merged.get(key);
   const resolved=!old||JSON.stringify(old)===payload?record:resolveOrderUpdate(old,record);
   if(!resolved)throw Error('Changed source record '+record.id+'. Check account and export dates. Journal unchanged.');
   merged.set(key,resolved);
  }
  if(!rows.length)throw Error('The Orders file does not contain the selected account.');
  files.set(digest,{filename:safeName,format:parsed.format,digest,bytes:bytes.length,
   normalized:hash(rows.map(r=>[r.row,r.digest])),mapping:hash([provider,parsed.format,name]),rows});
 }
 if(merged.size>50000)throw Error('Account exceeds the 50,000 record import limit.');
 return {files:[...files.values()],records:[...merged.values()]};
}

export function importTopstepFiles(db:Db,user:string,body:any,apply=false){
 const name=body?.sourceAccount;
 if(typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>250||/[\x00-\x1f]/.test(name))
  throw Error('Select one valid Topstep account.');
 const {files,records}=filesFor(body,name);
 return db.transaction(()=>{
  const scope=[user,provider,name];
  const batches=db.prepare(`SELECT id,content_sha256,format,byte_count,normalized_sha256,mapping_sha256,adapter_version,source_row_count,status,excluded_at
   FROM csv_import_batches WHERE user_id=? AND provider=? AND source_account_key=? ORDER BY id`).all(...scope) as StoredBatch[];
  const byDigest=new Map(batches.map(b=>[b.content_sha256,b]));
  const fresh:FileEvidence[]=[];
  const prior=db.prepare('SELECT records_json FROM topstep_csv_journals WHERE user_id=? AND source_name=?').get(user,name) as {records_json:string}|undefined;
  const baseline=batches.length?[]:(JSON.parse(prior?.records_json??'[]') as Row[]).map(r=>validRecord(r,name));
  const existingMembers=db.prepare('SELECT COUNT(*) n FROM csv_import_batches b JOIN csv_batch_records m ON m.batch_id=b.id WHERE b.user_id=? AND b.provider=? AND b.source_account_key=?').get(...scope) as {n:number};
  const selectMembers=db.prepare(`SELECT m.source_row,v.payload_sha256 FROM csv_batch_records m
   JOIN csv_source_record_versions v ON v.id=m.source_record_version_id WHERE m.batch_id=? ORDER BY m.source_row`);
  for(const file of files){
   const batch=byDigest.get(file.digest);
   if(!batch){fresh.push(file);continue;}
   if(batch.status!=='active')throw Error('This CSV file was excluded. It cannot be imported automatically.');
   if(batch.format!==file.format||batch.byte_count!==file.bytes||batch.normalized_sha256!==file.normalized||
      batch.mapping_sha256!==file.mapping||batch.adapter_version!==adapterVersion||batch.source_row_count!==file.rows.length||
      hash((selectMembers.all(batch.id) as {source_row:number;payload_sha256:string}[]).map(r=>[r.source_row,r.payload_sha256]))!==file.normalized)
    throw Error('Existing CSV file evidence differs. Review the original import before retrying.');
  }
  if(batches.length+fresh.length>MAX_BATCHES||existingMembers.n+fresh.reduce((n,f)=>n+f.rows.length,0)>MAX_MEMBERSHIPS)
   throw Error('Account file history limit reached. No evidence or journal data was removed.');
  // Derive journal inputs from the original bytes, not client-supplied rows.
  // Use the unchanged reconciliation transaction and its own preview token.
  const journalBody={sourceAccount:name,records,feeMode:body.feeMode,costs:body.costs};
  const preview=importTopstep(db,user,journalBody);
  const token=hash([preview.token,batches,existingMembers.n,baseline,files.map(f=>[f.digest,f.filename,f.normalized,f.mapping,adapterVersion])]);
  // This describes verified file identity, not a new matching algorithm.
  const fileResults=files.map(f=>({filename:f.filename,sourceRows:f.rows.length,status:byDigest.has(f.digest)?'already-saved':'new'}));
  if(!apply)return {...preview,token,fileResults};
  if(body.token!==token||!preview.positions)throw Error('Preview changed or no complete positions. Review the latest preview and retry.');
  const result=importTopstep(db,user,{...journalBody,token:preview.token},true);

  // Both the nested journal write and these inserts share this outer immediate
  // SQLite transaction; a failed membership, constraint or journal write rolls back all.
  const addVersion=db.prepare(`INSERT INTO csv_source_record_versions
   (id,user_id,provider,source_account_key,format,record_key,payload_sha256,payload_json,protected_pre_provenance)
   VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,provider,source_account_key,format,record_key,payload_sha256) DO NOTHING`);
  const selectVersion=db.prepare(`SELECT id,payload_json,protected_pre_provenance FROM csv_source_record_versions
   WHERE user_id=? AND provider=? AND source_account_key=? AND format=? AND record_key=? AND payload_sha256=?`);
  function version(record:Row,payload:string,digest:string,protect=false){
   addVersion.run(randomUUID(),...scope,record.format,record.id,digest,payload,protect?1:0);
   const v=selectVersion.get(...scope,record.format,record.id,digest) as {id:string;payload_json:string;protected_pre_provenance:number};
   if(v.payload_json!==payload||protect&&!v.protected_pre_provenance)throw Error('Existing source evidence differs. Journal unchanged.');
   return v.id;
  }
  for(const record of baseline){
   const payload=JSON.stringify(record);
   version(record,payload,sha(payload),true);
  }
  const addBatch=db.prepare(`INSERT INTO csv_import_batches
   (id,user_id,provider,source_account_key,format,filename,content_sha256,byte_count,normalized_sha256,adapter_version,mapping_sha256,source_row_count)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
  const addMember=db.prepare(`INSERT INTO csv_batch_records
   (batch_id,source_record_version_id,user_id,provider,source_account_key,format,source_row) VALUES(?,?,?,?,?,?,?)`);
  for(const file of fresh){
   const id=randomUUID();
   addBatch.run(id,...scope,file.format,file.filename,file.digest,file.bytes,file.normalized,adapterVersion,file.mapping,file.rows.length);
   for(const row of file.rows)addMember.run(id,version(row.record,row.payload,row.digest),...scope,file.format,row.row);
  }
  joinMovedTradeZella(db,user);
  return {...result,token,fileResults};
 }).immediate();
}
