import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importGenericFile,listGenericAccounts,getGenericAccount,saveGenericFixedValues,saveGenericMarketRates,changeGenericAccountRevision} from './GenericCsvImport';
import {setGenericFolderMode,startGenericBrowserWatch,checkGenericBrowserWatch,ingestGenericBrowserFiles,listGenericFolderWatches,readGenericPendingFile,ignoreGenericPendingFile} from './GenericCsvFolderMonitor';
import {changeGenericBatch,changeGenericAccount} from './GenericCsvBatchHistory';
import {changeGenericFormat} from './GenericCsvFormats';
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
 // These tests reuse the same rows in several accounts on purpose.
 const overlapChoices=Object.fromEntries(preview.overlaps.map(o=>[o.key,'separate']));
 return importGenericFile(db,body.profile,{...body,overlapChoices,token:preview.token},true);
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
  const changed=scoped([row('one','7','2','1')]),changePlan=importGenericFile(db,'owner',changed);
  assert.equal(changePlan.changedTrades,1);
  assert.throws(()=>importGenericFile(db,'owner',{...changed,token:changePlan.token},true),/different source details/);
  assert.throws(()=>importGenericFile(db,'owner',scoped([row('')])),/ID-less row overlaps/);
  assert.throws(()=>importGenericFile(db,'other',{...scoped([row('one')]),profile:'other'}),/Select an existing/);
  // A second generic account with the same name is isolated by UUID.
  const second=apply(db,{...initial,newAccount:{...initial.newAccount,id:otherId}});
  assert.equal(second.newTrades,1);assert.equal(count(db,'csv_generic_formats'),1);assert.equal(count(db,'trades'),3);
  assert.equal(count(db,'topstep_csv_journals'),0);assert.deepEqual(db.pragma('foreign_key_check'),[]);
  // An owner edit never locks the account and is never overwritten silently.
  db.prepare("UPDATE trades SET enter_price=99 WHERE id=?").run(t.id);
  assert.equal(apply(db,scoped([row('one'),row('three')])).newTrades,1);
  assert.equal(db.prepare('SELECT enter_price FROM trades WHERE id=?').pluck().get(t.id),99);
  assert.equal(count(db,'trades'),4);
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

test('generic browser import uses scoped lease and pinned format, deduplicates and retains problematic files for review',()=>{
 const db=fixture();
 try{
  apply(db,initial);apply(db,{...initial,newAccount:{...initial.newAccount,id:otherId}});
  const body={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  assert.throws(()=>ingestGenericBrowserFiles(db,'owner',{...body,files:[file([row('two')])]}),/no longer active/);
  setGenericFolderMode(db,'owner',{...body,mode:'browser'});
  startGenericBrowserWatch(db,'owner',body);
  assert.equal(checkGenericBrowserWatch(db,'owner',body).allowed,true);
  assert.throws(()=>startGenericBrowserWatch(db,'owner',{...body,browserOwner:'b'.repeat(32)}),/Another browser/);
  assert.throws(()=>startGenericBrowserWatch(db,'other',{...body,profile:'other'}),/existing Generic/);
  const second=file([row('two')],'second.csv');
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...body,files:[initial.file,second]}).imported,true);
  assert.equal(count(db,'trades'),3);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...body,files:[second]}).imported,false);
  assert.equal(count(db,'trades'),3);
  const malformed=file([row('two','999')],'conflict.csv');
  const result=ingestGenericBrowserFiles(db,'owner',{...body,files:[malformed]});
  assert.equal(result.imported,false);
  const pending=result.watches[0].pending[0];
  assert.equal(pending.filename,'conflict.csv');
  assert.equal(readGenericPendingFile(db,'owner',{...body,digest:pending.digest}).file.base64,malformed.base64);
  assert.throws(()=>readGenericPendingFile(db,'owner',{...body,sourceAccount:otherId,digest:pending.digest}),/Pending file/);
  ignoreGenericPendingFile(db,'owner',{...body,digest:pending.digest});
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...body,files:[malformed]}).watches[0].pending.length,0);
  // Exclusion is terminal for the exact original bytes, including a browser restart.
  const batch=db.prepare("SELECT id FROM csv_import_batches WHERE provider='generic' AND source_account_key=? AND filename='second.csv'").pluck().get(id) as string;
  const action={profile:'owner',accountId:id,action:'exclude'};
  const preview=changeGenericBatch(db,'owner',batch,action);
  changeGenericBatch(db,'owner',batch,{...action,token:preview.token},true);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...body,files:[second]}).imported,false);
  assert.equal(count(db,'trades'),2);
  setGenericFolderMode(db,'owner',{...body,mode:'manual'});
  assert.equal(checkGenericBrowserWatch(db,'owner',body).allowed,false);
  setGenericFolderMode(db,'owner',{...body,mode:'browser'});
  startGenericBrowserWatch(db,'owner',body);
  saveGenericAvailability(db,'owner',{profile:'owner',enabled:false});
  saveGenericAvailability(db,'owner',{profile:'owner',enabled:true});
  assert.equal(listGenericFolderWatches(db,'owner').watches[0].mode,'manual');
  assert.throws(()=>ingestGenericBrowserFiles(db,'owner',{...body,files:[file([row('three')])]}),/no longer active/);
  assert.equal(count(db,'topstep_csv_journals'),0);assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});
test('generic automation refuses a different source account and fixed values, preserving exact bytes for deliberate review',()=>{
 const db=fixture();
 try{
  const h=[...headers,'Account'];
  const f=(name:string,tradeId:string)=>({name:'named.csv',base64:Buffer.from(h.join(',')+'\n'+row(tradeId)+','+name).toString('base64')});
  const def=validateDefinition({...definition,headers:h,mapping:initialMapping(h)});
  apply(db,{...initial,format:{name:'Named',definition:def},file:f('Same','one')});
  const body={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...body,mode:'browser'});startGenericBrowserWatch(db,'owner',body);
  const wrong=ingestGenericBrowserFiles(db,'owner',{...body,files:[f('Different','two')]});
  assert.equal(wrong.imported,false);assert.match(wrong.watches[0].pending[0].message??'',/source account differs/);
  const fixedDef=validateDefinition({...definition,mapping:{...definition.mapping,commissions:{mode:'fixed'}}});
  // Separate account, separate immutable format.
  apply(db,{...initial,newAccount:{...initial.newAccount,id:otherId},format:{name:'Fixed',definition:fixedDef},fixedValues:{commissions:'1'}});
  const second={...body,sourceAccount:otherId};
  setGenericFolderMode(db,'owner',{...second,mode:'browser'});startGenericBrowserWatch(db,'owner',second);
  const fixed=ingestGenericBrowserFiles(db,'owner',{...second,files:[file([row('two')])]});
  assert.equal(fixed.imported,false);
  assert.match(fixed.watches.find(w=>w.account===otherId)!.pending[0].message??'',/fixed values/);
  assert.equal(count(db,'trades'),2);
 }finally{db.close();}
});

test('fixed values are account defaults only; confirmed imports save them, stale tokens/settings fail, and future browser files use them',()=>{
 const db=fixture();
 try{
  const fixedDef=validateDefinition({...definition,mapping:{...definition.mapping,commissions:{mode:'fixed'}}});
  const body={...initial,format:{name:'Fixed',definition:fixedDef},fixedValues:{commissions:'1'},rememberFixedValues:true};
  const plan=importGenericFile(db,'owner',body);
  assert.equal(count(db,'csv_generic_accounts'),0);
  assert.throws(()=>importGenericFile(db,'owner',{...body,rememberFixedValues:false,token:plan.token},true),/Preview changed/);
  importGenericFile(db,'owner',{...body,token:plan.token},true);
  const detail=getGenericAccount(db,'owner',id).account;
  assert.deepEqual(detail.fixedValues,{commissions:'1'});
  apply(db,{...body,newAccount:{...body.newAccount,id:otherId},rememberFixedValues:false});
  assert.deepEqual(getGenericAccount(db,'owner',otherId).account.fixedValues,{});
  const watcher={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watcher,mode:'browser'});startGenericBrowserWatch(db,'owner',watcher);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watcher,files:[file([row('two')],'next.csv')]}).imported,true);
  assert.equal(count(db,'trades'),3);
  const settings={profile:'owner',formatId:detail.format.id,formatVersion:detail.format.version,expectedFixedValues:detail.fixedValues,fixedValues:{commissions:'2'}};
  assert.throws(()=>saveGenericFixedValues(db,'other',id,{...settings,profile:'other'}),/existing Generic/);
  assert.throws(()=>saveGenericFixedValues(db,'owner',id,{...settings,fixedValues:{fees:'1'}}),/Unexpected/);
  assert.throws(()=>saveGenericFixedValues(db,'owner',id,{...settings,fixedValues:{commissions:'-1'}}),/Invalid fixed/);
  const historical=db.prepare("SELECT id,fees,commissions,manual_pl FROM trades ORDER BY id").all();
  const future={...scoped([row('three')]),fixedValues:{commissions:'1'},rememberFixedValues:true};
  const priorPreview=importGenericFile(db,'owner',future);
  saveGenericFixedValues(db,'owner',id,settings);
  assert.deepEqual(db.prepare("SELECT id,fees,commissions,manual_pl FROM trades ORDER BY id").all(),historical);
  assert.throws(()=>saveGenericFixedValues(db,'owner',id,settings),/settings changed/);
  assert.throws(()=>importGenericFile(db,'owner',{...future,token:priorPreview.token},true),/Preview changed/);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watcher,files:[file([row('three','7','1','2')],'future.csv')]}).imported,true);
  assert.equal(db.prepare("SELECT COUNT(*) FROM trades WHERE commissions=2").pluck().get(),1);
  const conflict=ingestGenericBrowserFiles(db,'owner',{...watcher,files:[file([row('two','7','1','2')],'conflict-new-cost.csv')]});
  assert.equal(conflict.imported,false);assert.match(conflict.watches[0].pending[0].message??'',/different source details/);
  const latest=getGenericAccount(db,'owner',id).account;
  saveGenericFixedValues(db,'owner',id,{...settings,expectedFixedValues:latest.fixedValues,fixedValues:{}});
  assert.deepEqual(getGenericAccount(db,'owner',id).account.fixedValues,{});
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watcher,files:[file([row('four')],'missing-default.csv')]}).imported,false);
  assert.equal(count(db,'trades'),4);
 }finally{db.close();}
});
test('remembering fixed defaults on an exact duplicate is explicit and creates no new journal rows',()=>{
 const db=fixture();
 try{
  const fixedDef=validateDefinition({...definition,mapping:{...definition.mapping,commissions:{mode:'fixed'}}});
  apply(db,{...initial,format:{name:'Fixed',definition:fixedDef},fixedValues:{commissions:'1'}});
  const request={...scoped([row('one')]),fixedValues:{commissions:'1'},rememberFixedValues:true};
  const preview=importGenericFile(db,'owner',request);
  assert.deepEqual(getGenericAccount(db,'owner',id).account.fixedValues,{});
  assert.equal(preview.fileStatus,'already-saved');
  importGenericFile(db,'owner',{...request,token:preview.token},true);
  assert.deepEqual(getGenericAccount(db,'owner',id).account.fixedValues,{commissions:'1'});
  assert.equal(count(db,'trades'),1);assert.equal(count(db,'csv_import_batches'),1);
 }finally{db.close();}
});
test('changed saved fixed values with ID-less history are never automatically applied to a potentially overlapping export',()=>{
 const db=fixture();
 try{
  const fixedDef=validateDefinition({...definition,mapping:{...definition.mapping,commissions:{mode:'fixed'},tradeId:{mode:'none'}}});
  apply(db,{...initial,format:{name:'IDless',definition:fixedDef},fixedValues:{commissions:'1'},rememberFixedValues:true});
  const detail=getGenericAccount(db,'owner',id).account;
  saveGenericFixedValues(db,'owner',id,{profile:'owner',formatId:detail.format.id,formatVersion:detail.format.version,expectedFixedValues:detail.fixedValues,fixedValues:{commissions:'2'}});
  const watch={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  const result=ingestGenericBrowserFiles(db,'owner',{...watch,files:[file([row('one','7','1','2')],'overlap.csv')]});
  assert.equal(result.imported,false);assert.match(result.watches[0].pending[0].message??'',/different source details/);
  assert.equal(count(db,'trades'),1);
 }finally{db.close();}
});


test('market rates save atomically by account, support automatic imports and queue missing or changed ID-less rates',()=>{
 const db=fixture();
 try{
  const marketDef=validateDefinition({...definition,mapping:{...definition.mapping,fees:{mode:'market'},commissions:{mode:'market'}}});
  const rates={MGC:{fees:'0.25',commissions:'0.75'}};
  const first={...initial,format:{name:'Markets',definition:marketDef},file:file([row('','9','','')]),marketRates:rates,rememberMarketRates:true};
  const preview=importGenericFile(db,'owner',first);
  assert.equal(count(db,'csv_generic_accounts'),0);
  assert.equal(preview.results[0].fees,0.25);
  apply(db,first);
  const detail=getGenericAccount(db,'owner',id).account;
  assert.deepEqual(detail.marketRates,rates);
  assert.deepEqual(detail.markets,['MGC']);
  apply(db,{...first,newAccount:{...first.newAccount,id:otherId},rememberMarketRates:false});
  assert.deepEqual(getGenericAccount(db,'owner',otherId).account.marketRates,{});
  const request={profile:'owner',formatId:detail.format.id,formatVersion:detail.format.version,expectedMarketRates:rates,marketRates:{...rates,MES:{fees:'0',commissions:'1'}}};
  assert.throws(()=>saveGenericMarketRates(db,'other',id,{...request,profile:'other'}),/existing Generic/);
  saveGenericMarketRates(db,'owner',id,request);
  assert.throws(()=>saveGenericMarketRates(db,'owner',id,request),/settings changed/);
  // Adding an unrelated rate does not invalidate the exact previously imported file.
  assert.equal(apply(db,{profile:'owner',accountId:id,file:first.file}).newTrades,0);
  const watch={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  const mes=file([row('','9','','').replace('MGC','MES')],'mes.csv');
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watch,files:[mes]}).imported,true);
  const unknown=file([row('new','9','','').replace('MGC','MNQ')],'unknown.csv');
  const pending=ingestGenericBrowserFiles(db,'owner',{...watch,files:[unknown]});
  assert.equal(pending.imported,false);assert.match(pending.watches[0].pending[0].message??'',/rate for MNQ/);
  const before=db.prepare("SELECT fees,commissions,manual_pl FROM trades WHERE id LIKE ? AND ticker='MGC'").get('gcsv:'+id+':%');
  const changed={...request.marketRates,MGC:{fees:'0.5',commissions:'0.75'}};
  saveGenericMarketRates(db,'owner',id,{...request,expectedMarketRates:request.marketRates,marketRates:changed});
  const overlap=file([row('','8.75','','')],'overlap.csv');
  assert.equal(importGenericFile(db,'owner',{profile:'owner',accountId:id,file:overlap}).changedTrades,1);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watch,files:[overlap]}).imported,false);
  assert.ok(listGenericFolderWatches(db,'owner').watches[0].pending.some(p=>/different source details/.test(p.message??'')));
  assert.deepEqual(db.prepare("SELECT fees,commissions,manual_pl FROM trades WHERE id LIKE ? AND ticker='MGC'").get('gcsv:'+id+':%'),before);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watch,files:[file([row('new-id','8.75','','')],'known-id.csv')]}).imported,true);
  assert.equal(count(db,'trades'),4);
 }finally{db.close();}
});


test('reviewed format revision adoption preserves old evidence, compatible settings and other accounts, and pauses changed mapping',()=>{
 const db=fixture();
 try{
  const original=validateDefinition({...definition,mapping:{...definition.mapping,fees:{mode:'market'},commissions:{mode:'fixed'}}});
  const first={...initial,format:{name:'Revision format',definition:original},file:file([row('','8','','')]),marketRates:{MGC:{fees:'1'}},rememberMarketRates:true,fixedValues:{commissions:'1'},rememberFixedValues:true};
  const saved=apply(db,first);
  apply(db,{...first,newAccount:{...first.newAccount,id:otherId}});
  const detail=getGenericAccount(db,'owner',id).account;
  const fmt=detail.format.id;
  const watch={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  const snapshot=Object.fromEntries(['trades','csv_import_batches','csv_source_record_versions','csv_batch_records'].map(t=>[t,db.prepare('SELECT * FROM '+t).all()]));
  const revised=validateDefinition({...original,mapping:{...original.mapping,commissions:{mode:'column',column:'Commission'}}});
  changeGenericFormat(db,'owner',{profile:'owner',action:'revise',id:fmt,version:1,name:'Revision format',definition:revised});
  assert.equal(getGenericAccount(db,'owner',id).account.format.version,1);
  assert.equal(getGenericAccount(db,'owner',id).account.latestFormat.version,2);
  const body={profile:'owner',formatId:fmt,expectedVersion:1,targetVersion:2};
  const plan=changeGenericAccountRevision(db,'owner',id,body);
  assert.deepEqual(plan.changedFields,['commissions']);assert.deepEqual(plan.removedFixedValues,['commissions']);
  assert.equal(plan.removedRateCount,0);assert.equal(plan.pauseAutomatic,true);
  assert.equal(getGenericAccount(db,'owner',id).account.format.version,1);
  assert.throws(()=>changeGenericAccountRevision(db,'other',id,{...body,profile:'other'}),/existing Generic/);
  assert.throws(()=>changeGenericAccountRevision(db,'owner',id,{...body,token:'stale'},true),/preview changed/i);
  assert.throws(()=>changeGenericAccountRevision(db,'owner',id,{...body,targetVersion:3}),/revision changed/);
  changeGenericAccountRevision(db,'owner',id,{...body,token:plan.token},true);
  const latest=getGenericAccount(db,'owner',id).account;
  assert.equal(latest.id,id);assert.equal(latest.format.version,2);
  assert.deepEqual(latest.fixedValues,{});assert.deepEqual(latest.marketRates,{MGC:{fees:'1'}});
  assert.equal(getGenericAccount(db,'owner',otherId).account.format.version,1);
  for(const [table,rows] of Object.entries(snapshot))assert.deepEqual(db.prepare('SELECT * FROM '+table).all(),rows);
  assert.equal(listGenericFolderWatches(db,'owner').watches[0].mode,'manual');
  assert.equal(checkGenericBrowserWatch(db,'owner',watch).allowed,false);
  assert.throws(()=>importGenericFile(db,'owner',{profile:'owner',accountId:id,format:{id:fmt,version:1},file:first.file}),/pinned format/);
  const pending=file([row('','8','','1')],'revision-overlap.csv');
  const preview=importGenericFile(db,'owner',{profile:'owner',accountId:id,file:pending});
  // Only a cost mapping changed, so the same execution is still recognized.
  assert.equal(preview.revisionOverlapReview,false);assert.equal(preview.alreadySaved,1);assert.equal(preview.changedTrades,0);
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  const queued=ingestGenericBrowserFiles(db,'owner',{...watch,files:[pending]});
  assert.equal(queued.imported,true);
  assert.equal(count(db,'trades'),2);
  // File restore still uses original evidence, never the updated mapping.
  const batchId=(saved as any).batchId;
  const exclude={profile:'owner',accountId:id,action:'exclude'};
  const removal=changeGenericBatch(db,'owner',batchId,exclude);
  changeGenericBatch(db,'owner',batchId,{...exclude,token:removal.token},true);
  const restore={...exclude,action:'restore'};
  const restored=changeGenericBatch(db,'owner',batchId,restore);
  changeGenericBatch(db,'owner',batchId,{...restore,token:restored.token},true);
  assert.equal(count(db,'trades'),2);assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('rename-only revision leaves monitoring and stable-ID imports intact; stale and archived revision plans reject',()=>{
 const db=fixture();
 try{
  apply(db,initial);
  const fmt=getGenericAccount(db,'owner',id).account.format.id;
  const watch={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  changeGenericFormat(db,'owner',{profile:'owner',action:'rename',id:fmt,version:1,name:'Renamed'});
  const body={profile:'owner',formatId:fmt,expectedVersion:1,targetVersion:2};
  const plan=changeGenericAccountRevision(db,'owner',id,body);
  assert.equal(plan.definitionChanged,false);assert.equal(plan.pauseAutomatic,false);
  changeGenericAccountRevision(db,'owner',id,{...body,token:plan.token},true);
  assert.equal(checkGenericBrowserWatch(db,'owner',watch).allowed,true);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watch,files:[file([row('two')],'rename-followup.csv')]}).imported,true);
  const revised=validateDefinition({...definition,mapping:{...definition.mapping,direction:{mode:'calc'}}});
  changeGenericFormat(db,'owner',{profile:'owner',action:'revise',id:fmt,version:2,name:'Renamed',definition:revised});
  const next={...body,expectedVersion:2,targetVersion:3};
  const nextPlan=changeGenericAccountRevision(db,'owner',id,next);
  changeGenericFormat(db,'owner',{profile:'owner',action:'archive',id:fmt,version:3});
  assert.throws(()=>changeGenericAccountRevision(db,'owner',id,{...next,token:nextPlan.token},true),/revision changed/);
  assert.throws(()=>changeGenericAccountRevision(db,'owner',id,{...next,targetVersion:4}),/revision changed/);
  assert.equal(getGenericAccount(db,'owner',id).account.format.version,2);
  changeGenericFormat(db,'owner',{profile:'owner',action:'restore',id:fmt,version:4});
  const final={...body,expectedVersion:2,targetVersion:5};
  const finalPlan=changeGenericAccountRevision(db,'owner',id,final);
  changeGenericAccountRevision(db,'owner',id,{...final,token:finalPlan.token},true);
  const preview=importGenericFile(db,'owner',{profile:'owner',accountId:id,file:file([row('two'),row('three')],'stable-overlap.csv')});
  assert.equal(preview.revisionOverlapReview,false);assert.equal(preview.newTrades,1);assert.equal(preview.alreadySaved,1);
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watch,files:[file([row('two'),row('three')],'stable-overlap.csv')]}).imported,true);
  assert.equal(count(db,'trades'),3);
 }finally{db.close();}
});

test('revision preview clears rate defaults when instrument or quantity mapping changes, and is stale after settings edits',()=>{
 const db=fixture();
 try{
  const original=validateDefinition({...definition,mapping:{...definition.mapping,fees:{mode:'market'},commissions:{mode:'fixed'}}});
  apply(db,{...initial,format:{name:'Basis',definition:original},file:file([row('one','8','','')]),marketRates:{MGC:{fees:'1'}},rememberMarketRates:true,fixedValues:{commissions:'1'},rememberFixedValues:true});
  const detail=getGenericAccount(db,'owner',id).account,fmt=detail.format.id;
  const revised=validateDefinition({...original,mapping:{...original.mapping,quantity:{mode:'fixed'}}});
  changeGenericFormat(db,'owner',{profile:'owner',action:'revise',id:fmt,version:1,name:'Basis',definition:revised});
  const body={profile:'owner',formatId:fmt,expectedVersion:1,targetVersion:2};
  const plan=changeGenericAccountRevision(db,'owner',id,body);
  assert.equal(plan.removedRateCount,1);assert.deepEqual(plan.removedFixedValues,[]);
  saveGenericFixedValues(db,'owner',id,{profile:'owner',formatId:fmt,formatVersion:1,expectedFixedValues:{commissions:'1'},fixedValues:{commissions:'2'}});
  assert.throws(()=>changeGenericAccountRevision(db,'owner',id,{...body,token:plan.token},true),/preview changed/i);
  const current=changeGenericAccountRevision(db,'owner',id,body);
  changeGenericAccountRevision(db,'owner',id,{...body,token:current.token},true);
  const saved=getGenericAccount(db,'owner',id).account;
  assert.deepEqual(saved.marketRates,{});assert.deepEqual(saved.fixedValues,{commissions:'2'});
  assert.equal(count(db,'trades'),1);
 }finally{db.close();}
});


test('rename changes only verified journal labels, preserves source account and stable UUID, and keeps auto import working',()=>{
 const db=fixture();
 try{
  const h=[...headers,'Account'];
  const named=(accountName:string,tradeId:string)=>({name:'named.csv',base64:Buffer.from(h.join(',')+'\n'+row(tradeId)+','+accountName).toString('base64')});
  const def=validateDefinition({...definition,headers:h,mapping:initialMapping(h)});
  apply(db,{...initial,format:{name:'Named',definition:def},file:named('Broker-123','one')});
  apply(db,{...initial,newAccount:{...initial.newAccount,id:otherId},format:{name:'Named',definition:def},file:named('Broker-456','one')});
  const detail=getGenericAccount(db,'owner',id).account;
  assert.equal(detail.name,'Same');assert.equal(detail.sourceAccountName,'Broker-123');
  const journalId=db.prepare("SELECT id FROM trades WHERE id LIKE ?").pluck().get('gcsv:'+id+':%') as string;
  db.prepare("UPDATE trades SET comments='Owner note' WHERE id=?").run(journalId);
  db.prepare("INSERT INTO tags(id,user_id,name,color) VALUES('fixture-tag','owner','Fixture','#123456')").run();
  db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?, 'fixture-tag')").run(journalId);
  const other=db.prepare("SELECT * FROM trades WHERE id LIKE ?").get('gcsv:'+otherId+':%');
  const evidence=db.prepare("SELECT * FROM csv_import_batches ORDER BY id").all();
  const watch={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  const body={profile:'owner',action:'rename',name:'My display name'};
  const preview=changeGenericAccount(db,'owner',id,body);
  assert.equal(preview.tradeCount,1);assert.equal(preview.sourceAccountName,'Broker-123');
  assert.throws(()=>changeGenericAccount(db,'other',id,{...body,profile:'other'}),/existing Generic/);
  assert.throws(()=>changeGenericAccount(db,'owner',id,{...body,token:'bad'},true),/preview changed/i);
  assert.equal(getGenericAccount(db,'owner',id).account.name,'Same');
  changeGenericAccount(db,'owner',id,{...body,token:preview.token},true);
  const renamed=getGenericAccount(db,'owner',id).account;
  assert.equal(renamed.id,id);assert.equal(renamed.name,'My display name');assert.equal(renamed.sourceAccountName,'Broker-123');
  assert.deepEqual(db.prepare('SELECT id,account,comments FROM trades WHERE id=?').get(journalId),{id:journalId,account:'My display name',comments:'Owner note'});
  assert.equal(count(db,'trade_tags'),1);
  assert.deepEqual(db.prepare("SELECT * FROM trades WHERE id LIKE ?").get('gcsv:'+otherId+':%'),other);
  assert.deepEqual(db.prepare("SELECT * FROM csv_import_batches ORDER BY id").all(),evidence);
  assert.equal(checkGenericBrowserWatch(db,'owner',watch).allowed,true);
  assert.equal(ingestGenericBrowserFiles(db,'owner',{...watch,files:[named('Broker-123','two')]}).imported,true);
  const wrong=ingestGenericBrowserFiles(db,'owner',{...watch,files:[named('My display name','three')]});
  assert.equal(wrong.imported,false);assert.match(wrong.watches[0].pending[0].message??'',/source account differs/);
  assert.equal(count(db,'trades'),3);
  // Legacy accounts without a stored source name keep their prior match basis.
  db.prepare("UPDATE csv_generic_accounts SET source_account_name=NULL WHERE id=?").run(otherId);
  const legacy={profile:'owner',action:'rename',name:'Legacy renamed'};
  const legacyPlan=changeGenericAccount(db,'owner',otherId,legacy);
  changeGenericAccount(db,'owner',otherId,{...legacy,token:legacyPlan.token},true);
  assert.equal(getGenericAccount(db,'owner',otherId).account.sourceAccountName,'Same');
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('account removal previews complete scoped history, protects notes/tags/independent evidence, and rolls back on failure',()=>{
 const db=fixture();
 try{
  const first=apply(db,{...initial,file:file([row('one'),row('two')],'one.csv')});
  apply(db,scoped([row('two'),row('three')]));
  apply(db,{...initial,newAccount:{...initial.newAccount,id:otherId}});
  db.prepare("INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,account) VALUES('manual-fixture','owner','MES','2026-12-01T10:00:00Z','2026-12-01T10:05:00Z',10,11,1,'Same')").run();
  const exclude={profile:'owner',accountId:id,action:'exclude'};
  const batchId=(first as any).batchId;
  const p=changeGenericBatch(db,'owner',batchId,exclude);
  changeGenericBatch(db,'owner',batchId,{...exclude,token:p.token},true);
  const watch={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
  setGenericFolderMode(db,'owner',{...watch,mode:'browser'});startGenericBrowserWatch(db,'owner',watch);
  const bad1=file([row('bad1','20')],'bad1.csv'),bad2=file([row('bad2','20')],'bad2.csv');
  ingestGenericBrowserFiles(db,'owner',{...watch,files:[bad1,bad2]});
  const queued=listGenericFolderWatches(db,'owner').watches[0].pending;
  assert.equal(queued.length,2);
  ignoreGenericPendingFile(db,'owner',{...watch,digest:queued[0].digest});
  const body={profile:'owner',action:'remove'};
  const preview=changeGenericAccount(db,'owner',id,body);
  assert.deepEqual([preview.tradeCount,preview.activeFiles,preview.removedFiles,preview.pendingFiles,preview.ignoredFiles],[2,1,1,1,1]);
  assert.equal(count(db,'trades'),4);
  assert.throws(()=>changeGenericAccount(db,'other',id,{...body,profile:'other'}),/existing Generic/);
  assert.throws(()=>changeGenericAccount(db,'owner',id,{...body,token:'wrong'},true),/preview changed/i);
  const jid=db.prepare("SELECT id FROM trades WHERE id LIKE ? ORDER BY id LIMIT 1").pluck().get('gcsv:'+id+':%') as string;
  db.prepare("UPDATE trades SET comments='Keep this' WHERE id=?").run(jid);
  assert.throws(()=>changeGenericAccount(db,'owner',id,{...body,token:preview.token},true),/annotations/);
  db.prepare("UPDATE trades SET comments='' WHERE id=?").run(jid);
  db.prepare("INSERT INTO tags(id,user_id,name,color) VALUES('fixture-tag','owner','Fixture','#123456')").run();
  db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?, 'fixture-tag')").run(jid);
  assert.throws(()=>changeGenericAccount(db,'owner',id,body),/annotations/);
  db.prepare("DELETE FROM trade_tags WHERE trade_id=?").run(jid);
  db.prepare("INSERT INTO tradezella_imported_trades(id,user_id,source_account_name,source_fingerprint,trade_id) VALUES('fixture-link','owner','Fixture','hash',?)").run(jid);
  assert.throws(()=>changeGenericAccount(db,'owner',id,body),/independent import evidence/);
  db.prepare("DELETE FROM tradezella_imported_trades WHERE id='fixture-link'").run();
  const snapshot=Object.fromEntries(['trades','csv_generic_accounts','csv_generic_formats','csv_import_batches','csv_source_record_versions','csv_batch_records','csv_folder_watches','csv_folder_pending_files'].map(t=>[t,db.prepare('SELECT * FROM '+t).all()]));
  db.exec("CREATE TRIGGER generic_remove_fail BEFORE DELETE ON csv_generic_accounts BEGIN SELECT RAISE(ABORT,'fixture rollback'); END;");
  const fresh=changeGenericAccount(db,'owner',id,body);
  assert.throws(()=>changeGenericAccount(db,'owner',id,{...body,token:fresh.token},true),/fixture rollback/);
  for(const [table,rows] of Object.entries(snapshot))assert.deepEqual(db.prepare('SELECT * FROM '+table).all(),rows);
  db.exec('DROP TRIGGER generic_remove_fail');
  changeGenericAccount(db,'owner',id,{...body,token:fresh.token},true);
  assert.equal(count(db,'trades'),2);assert.equal(count(db,'csv_generic_accounts'),1);
  assert.equal(getGenericAccount(db,'owner',otherId).account.name,'Same');
  assert.equal(count(db,'csv_generic_formats'),1);
  assert.deepEqual(db.prepare("SELECT account FROM trades WHERE id='manual-fixture'").get(),{account:'Same'});
  for(const t of ['csv_import_batches','csv_source_record_versions','csv_batch_records','csv_folder_watches','csv_folder_pending_files'])
   assert.equal(db.prepare('SELECT COUNT(*) FROM '+t+" WHERE user_id='owner' AND provider='generic' AND source_account_key=?").pluck().get(id),0);
  assert.throws(()=>getGenericAccount(db,'owner',id),/existing Generic/);
  assert.throws(()=>ingestGenericBrowserFiles(db,'owner',{...watch,files:[initial.file]}),/existing Generic/);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});
