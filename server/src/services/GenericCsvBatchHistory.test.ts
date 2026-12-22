import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importGenericFile} from './GenericCsvImport';
import {changeGenericBatch,listGenericBatches} from './GenericCsvBatchHistory';
import {saveGenericAvailability} from './CsvImportAvailability';
const {initialMapping}=require('../../../client/utils/genericCsvPreview.js');
const {validateDefinition}=require('../../../client/utils/genericCsvFormats.js');
const headers=['Symbol','EntryTime','ExitTime','EntryPrice','ExitPrice','Qty','Side','GrossPL','NetPL','ExchangeFees','Commission','TradeID'];
const definition=validateDefinition({schemaVersion:1,headers,delimiter:',',mapping:initialMapping(headers),conventions:{decimal:'auto',dateFormat:'auto',costSign:'auto',zone:''}});
const row=(id:string)=>['MGC','2026-12-01T10:00:00Z','2026-12-01T10:05:00Z','10','11','1','Long','10','8','1','1',id].join(',');
const file=(ids:string[],name:string)=>({name,base64:Buffer.from([headers.join(','),...ids.map(row)].join('\n')).toString('base64')});
const id='10000000-0000-4000-8000-000000000001';
test('Generic CSV exclude/restore keeps independently supported trades, stable IDs and original file evidence',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const u of ['owner','other'])db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?, 'fixture')").run(u,u+'@fixture.invalid');
  saveGenericAvailability(db,'owner',{profile:'owner',enabled:true});saveGenericAvailability(db,'other',{profile:'other',enabled:true});
  function write(body:any){
   const p=importGenericFile(db,'owner',body);
   importGenericFile(db,'owner',{...body,token:p.token},true);
  }
  function action(batch:string,kind:string){
   const body={profile:'owner',accountId:id,action:kind};
   const p=changeGenericBatch(db,'owner',batch,body);
   return {p,apply:()=>changeGenericBatch(db,'owner',batch,{...body,token:p.token},true)};
  }
  const count=(table:string)=>db.prepare('SELECT COUNT(*) FROM '+table).pluck().get();
  const first={profile:'owner',newAccount:{id,name:'Fixture',currency:'USD'},format:{name:'Example',definition},file:file(['one','two'],'first.csv')};
  write(first);
  const ids=db.prepare('SELECT id FROM trades ORDER BY id').pluck().all();
  const second={profile:'owner',accountId:id,file:file(['two','three'],'second.csv')};write(second);
  const batches=listGenericBatches(db,'owner',id).batches,a=batches.find(b=>b.filename==='first.csv')!,b=batches.find(b=>b.filename==='second.csv')!;
  assert.equal(count('trades'),3);assert.equal(count('csv_batch_records'),4);
  assert.throws(()=>listGenericBatches(db,'other',id),/Select an existing/);
  const removal=action(a.id,'exclude');assert.equal(removal.p.removedTrades,1);assert.equal(count('trades'),3);
  assert.throws(()=>changeGenericBatch(db,'owner',a.id,{profile:'owner',accountId:id,action:'exclude',token:'bad'},true),/changed/);
  removal.apply();assert.equal(count('trades'),2);assert.equal(count('csv_batch_records'),4);
  assert.equal(listGenericBatches(db,'owner',id).batches.find(f=>f.id===a.id)?.status,'excluded');
  assert.throws(()=>importGenericFile(db,'owner',{profile:'owner',accountId:id,file:first.file}),/excluded/);
  const restore=action(a.id,'restore');assert.equal(restore.p.restoredTrades,1);restore.apply();
  assert.equal(count('trades'),3);for(const old of ids)assert.ok(db.prepare('SELECT 1 FROM trades WHERE id=?').get(old));
  // Owner annotation is protected if its final supporting file is removed.
  const unique=db.prepare(`SELECT v.record_key FROM csv_source_record_versions v JOIN csv_batch_records m ON m.source_record_version_id=v.id
   GROUP BY v.id HAVING COUNT(*)=1 AND MAX(m.batch_id)=?`).pluck().get(b.id) as string;
  const {journalId}=require('./GenericCsvImport');
  const stale=action(b.id,'exclude');
  db.prepare("UPDATE trades SET comments='Do not lose this' WHERE id=?").run(journalId(id,unique));
  assert.throws(()=>stale.apply(),/annotations/);
  assert.throws(()=>action(b.id,'exclude'),/annotations/);
  assert.equal(count('trades'),3);assert.equal(count('csv_import_batches'),2);assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});
