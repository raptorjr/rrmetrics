import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importTopstepFiles} from './TopstepFileProvenance';
import {importTopstep} from './TopstepJournal';
import {listTopstepBatches,planTopstepBatchEvidence} from './TopstepBatchEvidence';

const {account,orders,opening,partial,closing,trades,order}=require('../../../scripts/fixtures/topstep-csv.cjs');
const {recognize}=require('../../../client/utils/csvImportSandbox');
const {adapters}=require('../../../client/utils/topstepCsvAdapter');
const config={sourceAccount:account,feeMode:'separate',costs:{[JSON.stringify([account,'MGC'])]:{fee:0.5,commission:0.25}}};
const upload=(name:string,text:string)=>({name,base64:Buffer.from(text).toString('base64')});
const save=(db:Database.Database,files:ReturnType<typeof upload>[],name=account,user='owner')=>{
 const body={...config,sourceAccount:name,files};
 return importTopstepFiles(db,user,{...body,token:importTopstepFiles(db,user,body).token},true);
};
const rows=(db:Database.Database,sql:string,...params:any[])=>db.prepare(sql).all(...params) as any[];
const id=(db:Database.Database,name:string)=>rows(db,'SELECT id FROM csv_import_batches WHERE filename=?',name)[0].id as string;
const plan=(db:Database.Database,file:string,action:'exclude'|'restore'='exclude')=>planTopstepBatchEvidence(db,'owner',account,id(db,file),action);
const withDb=(fn:(db:Database.Database)=>void)=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const user of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(user,user+'@example.invalid','fixture');
  fn(db);
 }finally{db.close();}
};

test('sole file exclusion proposes empty evidence without writing; exact restore proposes original records',()=>withDb(db=>{
 save(db,[upload('sole.csv',trades)]);
 const original=db.serialize();
 const first=plan(db,'sole.csv');
 assert.deepEqual([first.removed,first.added,first.changed],[2,0,0]);
 assert.equal(first.beforeRecords.length,2);
 assert.deepEqual(first.afterRecords,[]);
 assert.equal(first.evidenceToken,plan(db,'sole.csv').evidenceToken);
 assert.deepEqual(db.serialize(),original);
 assert.throws(()=>plan(db,'sole.csv','restore'),/status changed/);
 // Evidence-layer fixture ONLY: model a consistent excluded source-record
 // state. No production mutation path or journal row restoration is exercised.
 db.prepare("UPDATE csv_import_batches SET status='excluded',excluded_at='2026-12-18' WHERE id=?").run(first.batch.id);
 db.prepare("UPDATE topstep_csv_journals SET records_json='[]' WHERE user_id='owner' AND source_name=?").run(account);
 const excluded=db.serialize();
 const restored=plan(db,'sole.csv','restore');
 assert.deepEqual(restored.afterRecords,first.beforeRecords);
 assert.deepEqual([restored.removed,restored.added,restored.changed],[0,2,0]);
 assert.notEqual(restored.evidenceToken,first.evidenceToken);
 assert.deepEqual(db.serialize(),excluded);
 assert.throws(()=>plan(db,'sole.csv'),/status changed/);
}));

test('overlapping files and same-file duplicate memberships preserve surviving observations',()=>withDb(db=>{
 const overlap=trades+'\r\n'+trades.split('\r\n')[1];
 save(db,[upload('first.csv',trades),upload('overlap.csv',overlap)]);
 const files=listTopstepBatches(db,'owner',account);
 assert.deepEqual(files.map(f=>f.sourceRows).sort(),[2,3]);
 assert.ok(files.every(f=>!('payload_json' in f)&&!('records' in f)));
 const before=db.serialize();
 for(const file of ['first.csv','overlap.csv']){
  const result=plan(db,file);
  assert.deepEqual(result.afterRecords,result.beforeRecords);
  assert.deepEqual([result.removed,result.added,result.changed],[0,0,0]);
 }
 assert.notEqual(plan(db,'first.csv').evidenceToken,plan(db,'overlap.csv').evidenceToken);
 assert.deepEqual(db.serialize(),before);
}));

test('protected baseline survives removing its last tracked membership; unrelated new records do not',()=>withDb(db=>{
 const raw=recognize(trades,adapters,{tradesAccount:account}).records;
 const body={...config,records:raw};
 importTopstep(db,'owner',{...body,token:importTopstep(db,'owner',body).token},true);
 save(db,[upload('baseline.csv',trades)]);
 const extra=orders(order('later-open',30,'Bid','Opening',200,1),order('later-close',40,'Ask','Closing',202,1));
 save(db,[upload('later.csv',extra)]);
 const before=db.serialize();
 const protectedPlan=plan(db,'baseline.csv');
 assert.equal(protectedPlan.removed,0);
 const extraPlan=plan(db,'later.csv');
 assert.equal(extraPlan.removed,2);
 assert.deepEqual(extraPlan.afterRecords,protectedPlan.beforeRecords.filter(r=>r.format==='TopstepX Trades'));
 assert.deepEqual(db.serialize(),before);
}));

test('removing a newer order observation falls back to the still-active older status',()=>withDb(db=>{
 const working=opening.split(',');working[3]='Working';working[8]='';working[9]='';
 save(db,[upload('trades.csv',trades),upload('working.csv',orders(working.join(',')))]);
 save(db,[upload('filled.csv',orders(opening,partial,closing))]);
 const before=db.serialize();
 const older=plan(db,'working.csv');
 assert.deepEqual(older.afterRecords,older.beforeRecords);
 const newer=plan(db,'filled.csv');
 assert.equal(newer.beforeRecords.find(r=>r.id==='open')?.status,'Filled');
 assert.equal(newer.afterRecords.find(r=>r.id==='open')?.status,'Working');
 assert.deepEqual([newer.removed,newer.added,newer.changed],[2,0,1]);
 assert.deepEqual(db.serialize(),before);
}));

test('removing a winner cannot silently pick between conflicting surviving lower-ranked observations',()=>withDb(db=>{
 const a=opening.split(',');a[3]='Working';a[8]='';a[9]='';
 const b=[...a];b[10]='Closing';
 save(db,[upload('trades.csv',trades),upload('working-a.csv',orders(a.join(',')))]);
 save(db,[upload('filled.csv',orders(opening,partial,closing))]);
 save(db,[upload('working-b.csv',orders(b.join(',')))]);
 const original=db.serialize();
 assert.throws(()=>plan(db,'filled.csv'),/observations conflict/);
 assert.deepEqual(plan(db,'working-b.csv').afterRecords,plan(db,'working-a.csv').afterRecords);
 assert.deepEqual(db.serialize(),original);
}));

test('batch history and preview are scoped by owner and account, including mixed Orders files',()=>withDb(db=>{
 const name='Other fixture account';
 const mixed=orders(opening,partial,closing,order('b-open',30,'Bid','Opening',200,1,name),order('b-close',40,'Ask','Closing',202,1,name));
 const f=upload('mixed.csv',mixed);
 save(db,[f]);
 save(db,[f],account,'other');
 // Explicit costs are necessary for Orders without Trades evidence.
 const body={...config,sourceAccount:name,files:[f],costs:{[JSON.stringify([name,'MGC'])]:{fee:0.5,commission:0.25}}};
 importTopstepFiles(db,'owner',{...body,token:importTopstepFiles(db,'owner',body).token},true);
 const first=listTopstepBatches(db,'owner',account)[0],second=listTopstepBatches(db,'owner',name)[0],third=listTopstepBatches(db,'other',account)[0];
 assert.equal(first.contentSha256,second.contentSha256);
 assert.equal(first.contentSha256,third.contentSha256);
 const before=db.serialize();
 assert.notEqual(first.id,second.id);
 assert.notEqual(first.id,third.id);
 assert.equal(first.sourceRows,3);
 assert.equal(second.sourceRows,2);
 assert.equal(planTopstepBatchEvidence(db,'owner',account,first.id,'exclude').removed,3);
 assert.throws(()=>planTopstepBatchEvidence(db,'owner',name,first.id,'exclude'),/not found/);
 assert.throws(()=>planTopstepBatchEvidence(db,'other',account,first.id,'exclude'),/not found/);
 assert.throws(()=>planTopstepBatchEvidence(db,'owner',account,second.id,'exclude'),/not found/);
 assert.deepEqual(listTopstepBatches(db,'other',name),[]);
 assert.deepEqual(db.serialize(),before);
}));

for(const [label,sql] of [
 ['missing membership',"DELETE FROM csv_batch_records WHERE source_row=2"],
 ['payload mismatch',"UPDATE csv_source_record_versions SET payload_json=json_set(payload_json,'$.gross',321)"],
 ['mapping mismatch',"UPDATE csv_import_batches SET mapping_sha256=content_sha256"],
 ['adapter mismatch',"UPDATE csv_import_batches SET adapter_version='unsupported'"],
 ['untracked canonical state',"UPDATE topstep_csv_journals SET records_json='[]'"]
])test('invalid provenance blocks read-only planning: '+label,()=>withDb(db=>{
 save(db,[upload('file.csv',trades)]);
 db.exec(sql);
 const before=db.serialize();
 assert.throws(()=>plan(db,'file.csv'),/Stored Topstep CSV evidence differs/);
 assert.deepEqual(db.serialize(),before);
}));

test('evidence token changes when another file, journal setting or membership state changes',()=>withDb(db=>{
 save(db,[upload('file.csv',trades)]);
 const first=plan(db,'file.csv').evidenceToken;
 save(db,[upload('overlap.csv',trades+'\r\n')]);
 const second=plan(db,'file.csv').evidenceToken;
 assert.notEqual(first,second);
 db.prepare("UPDATE topstep_csv_journals SET settings_json=json_set(settings_json,'$.feeMode','inclusive') WHERE user_id='owner'").run();
 const third=plan(db,'file.csv').evidenceToken;
 assert.notEqual(second,third);
 db.prepare("UPDATE csv_import_batches SET status='excluded',excluded_at='2026-12-18' WHERE filename='overlap.csv'").run();
 assert.notEqual(third,plan(db,'file.csv').evidenceToken);
}));

test('a valid unprotected observation without a file membership is not silently accepted',()=>withDb(db=>{
 save(db,[upload('file.csv',trades)]);
 const v=rows(db,'SELECT * FROM csv_source_record_versions LIMIT 1')[0];
 const record={...JSON.parse(v.payload_json),id:'orphan'},payload=JSON.stringify(record);
 db.prepare('INSERT INTO csv_source_record_versions(id,user_id,provider,source_account_key,format,record_key,payload_sha256,payload_json) VALUES(?,?,?,?,?,?,?,?)')
  .run('orphan',v.user_id,v.provider,v.source_account_key,v.format,record.id,createHash('sha256').update(payload).digest('hex'),payload);
 const before=db.serialize();
 assert.throws(()=>plan(db,'file.csv'),/Stored Topstep CSV evidence differs/);
 assert.deepEqual(db.serialize(),before);
}));
