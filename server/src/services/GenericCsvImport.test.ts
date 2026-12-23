import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importGenericFile,listGenericAccounts,getGenericAccount} from './GenericCsvImport';
import {saveGenericAvailability} from './CsvImportAvailability';
const {initialMapping}=require('../../../client/utils/genericCsvPreview.js');
const {validateDefinition}=require('../../../client/utils/genericCsvFormats.js');
const headers=['Symbol','EntryTime','ExitTime','EntryPrice','ExitPrice','Qty','Side','GrossPL','NetPL','ExchangeFees','Commission','TradeID'];
const definition=validateDefinition({schemaVersion:1,headers,delimiter:',',mapping:initialMapping(headers),conventions:{decimal:'auto',dateFormat:'auto',costSign:'auto',zone:''}});
const row=(id:string,net='8',fees='1',commission='1')=>['MGC','2026-12-01T10:00:00Z','2026-12-01T10:05:00Z','10','11','1','Long','10',net,fees,commission,id].join(',');
const file=(rows:string[],name='fixture.csv')=>({name,base64:Buffer.from([headers.join(','),...rows].join('\n')).toString('base64')});
const id='10000000-0000-4000-8000-000000000001',otherId='10000000-0000-4000-8000-000000000002';
function fixture(){
 const db=new Database(':memory:');
 db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 for(const u of ['owner','other'])db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?, 'fixture')").run(u,u+'@fixture.invalid');
 saveGenericAvailability(db,'owner',{profile:'owner',enabled:true});
 saveGenericAvailability(db,'other',{profile:'other',enabled:true});
 return db;
}
const initial={profile:'owner',newAccount:{id,name:'Same',currency:'USD'},format:{name:'Example format',definition},file:file([row('one')])};
const scoped=(rows:string[],accountId=id)=>({profile:'owner',accountId,file:file(rows)});
function count(db:Database.Database,table:string){return db.prepare('SELECT COUNT(*) FROM '+table).pluck().get();}
function apply(db:Database.Database,body:any){
 const preview=importGenericFile(db,body.profile,body);
 return importGenericFile(db,body.profile,{...body,token:preview.token},true);
}
test('generic import transaction creates format, stable account, original file membership and journal only on confirmed apply',()=>{
 const db=fixture();
 try{
  const preview=importGenericFile(db,'owner',initial);
  assert.equal(preview.newTrades,1);
  for(const table of ['csv_generic_accounts','csv_generic_formats','csv_import_batches','csv_source_record_versions','csv_batch_records','trades'])
   assert.equal(count(db,table),0);
  assert.throws(()=>importGenericFile(db,'owner',{...initial,token:'wrong'},true),/Preview changed/);
  assert.equal(count(db,'trades'),0);
  const saved=importGenericFile(db,'owner',{...initial,token:preview.token},true);
  assert.equal('saved' in saved&&saved.saved,true);
  const t=db.prepare('SELECT * FROM trades').get() as any;
  assert.match(t.id,new RegExp('^gcsv:'+id+':[0-9a-f]{64}$'));
  assert.equal(t.tradovate_source,'generic-csv');assert.equal(t.manual_pl,8);assert.equal(t.gross_pl,10);
  assert.equal(t.fees,1);assert.equal(t.commissions,1);assert.equal(t.currency_code,'USD');
  assert.equal(t.broker_connection_id,null);
  for(const table of ['csv_generic_accounts','csv_generic_formats','csv_import_batches','csv_source_record_versions','csv_batch_records','trades'])
   assert.equal(count(db,table),1);
  assert.deepEqual(listGenericAccounts(db,'other').accounts,[]);
  const detail=getGenericAccount(db,'owner',id);
  assert.equal(detail.account.id,id);assert.equal(detail.account.format.version,1);
  assert.deepEqual(detail.account.format.definition,definition);
  assert.throws(()=>getGenericAccount(db,'other',id),/Select an existing/);
  db.prepare("UPDATE trades SET comments='Owner annotation' WHERE id=?").run(t.id);
  const retry=apply(db,scoped([row('one')]));
  assert.equal(retry.fileStatus,'already-saved');assert.equal(retry.newTrades,0);
  assert.equal(count(db,'csv_import_batches'),1);assert.equal(count(db,'trades'),1);
  const overlap=apply(db,scoped([row('one'),row('two')]));
  assert.equal(overlap.newTrades,1);assert.equal(overlap.alreadySaved,1);
  assert.equal(count(db,'trades'),2);assert.equal(count(db,'csv_batch_records'),3);
  assert.equal(db.prepare('SELECT comments FROM trades WHERE id=?').pluck().get(t.id),'Owner annotation');
  assert.throws(()=>importGenericFile(db,'owner',scoped([row('one','7','2','1')])),/different source details/);
  assert.throws(()=>importGenericFile(db,'owner',scoped([row('')])),/ID-less row overlaps/);
  assert.throws(()=>importGenericFile(db,'other',{...scoped([row('one')]),profile:'other'}),/Select an existing/);
  // A second generic account with the same name is isolated by UUID.
  const second=apply(db,{...initial,newAccount:{...initial.newAccount,id:otherId}});
  assert.equal(second.newTrades,1);assert.equal(count(db,'csv_generic_formats'),1);assert.equal(count(db,'trades'),3);
  assert.equal(count(db,'topstep_csv_journals'),0);assert.deepEqual(db.pragma('foreign_key_check'),[]);
  db.prepare("UPDATE trades SET enter_price=99 WHERE id=?").run(t.id);
  assert.throws(()=>importGenericFile(db,'owner',scoped([row('three')])),/journal differs/);
  assert.equal(count(db,'trades'),3);
 }finally{db.close();}
});
test('a failed journal insert rolls back new account, new format, source records and membership',()=>{
 const db=fixture();
 try{
  const p=importGenericFile(db,'owner',initial);
  db.exec("CREATE TRIGGER generic_fixture_fail BEFORE INSERT ON trades BEGIN SELECT RAISE(ABORT,'fixture'); END;");
  assert.throws(()=>importGenericFile(db,'owner',{...initial,token:p.token},true),/fixture/);
  for(const table of ['csv_generic_accounts','csv_generic_formats','csv_import_batches','csv_source_record_versions','csv_batch_records','trades'])
   assert.equal(count(db,table),0);
 }finally{db.close();}
});
