import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importTopstepFiles} from './TopstepFileProvenance';
import {hasCsvBinding} from './TopstepJournal';
import {reconcileProjectXHistory,clearProjectXImport} from './ProjectXSync';
import {readTopstepPositionAliases} from './TopstepPositionAliases';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
import {deleteTrade,bulkDeleteTrades} from '../db/trades';

const {account,trades}=require('../../../scripts/fixtures/topstep-csv.cjs');
const connection='fixture-connection',contractId='CON.F.US.MGC.H25',positionKey='px:44:'+contractId+':1';
const apiId='px:'+connection+':'+positionKey;
const body=(csv=trades)=>({sourceAccount:account,feeMode:'separate',
 files:[{name:'fixture.csv',base64:Buffer.from(csv).toString('base64')}]});
const save=(db:Database.Database,csv=trades)=>{
 const b=body(csv),preview=importTopstepFiles(db,'owner',b);
 return importTopstepFiles(db,'owner',{...b,token:preview.token},true);
};
const leg=(id:number,time:string,side:number,price:number,size:number,profitAndLoss:number|null,accountId=44):ProjectXTradeLeg=>
 ({id,accountId,contractId,creationTimestamp:'2025-02-03T09:00:'+time+'Z',side,price,size,profitAndLoss,
  fees:0.5,commissions:0.25,voided:false,orderId:id,fillId:id});
const legs=[leg(1,'00.110',0,200,1,null),leg(2,'00.820',0,200,2,null),leg(3,'10.590',1,202,1,20),leg(4,'20.100',1,205,2,100)];
const later=[leg(5,'30.000',0,210,1,null),leg(6,'40.000',1,212,1,20)];
const sync=(db:Database.Database,input:ProjectXTradeLeg[]=legs,append=false,owner='owner',conn=connection)=>
 reconcileProjectXHistory(db,owner,conn,input,new Map([[44,'Friendly'],[45,'Another']]),{[contractId]:'MGC'},1,false,[44,45],
  new Set(),{},append);
const all=(db:Database.Database,sql:string,...args:any[])=>db.prepare(sql).all(...args) as any[];
const one=(db:Database.Database,sql:string,...args:any[])=>db.prepare(sql).get(...args) as any;
const count=(db:Database.Database,table:string)=>one(db,'SELECT count(*) n FROM '+table).n as number;
function addConnection(db:Database.Database,owner='owner',conn=connection,name=account){
 db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES(?,?,'projectx')").run(conn,owner);
 db.prepare('INSERT INTO projectx_connections(id,broker_connection_id,account_settings) VALUES(?,?,?)')
  .run('child-'+conn,conn,JSON.stringify({44:{accountName:name,displayName:'Friendly'},45:{accountName:name+' other'}}));
}
function persistLegs(db:Database.Database,items=legs){
 const put=db.prepare(`INSERT INTO projectx_trade_legs(broker_connection_id,account_id,trade_id,contract_id,creation_timestamp,voided,raw_json,updated_at)
  VALUES(?,?,?,?,?,?,?,?)`);
 for(const l of items)put.run(connection,l.accountId,l.id,l.contractId,l.creationTimestamp,l.voided?1:0,JSON.stringify(l),l.creationTimestamp);
}
function withDb(fn:(db:Database.Database)=>void){
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.invalid','fixture');
  fn(db);
 }finally{db.close();}
}
function csvFirst(db:Database.Database){
 save(db);
 const id=one(db,'SELECT id FROM trades').id as string;
 assert.match(id,/^tsx:/);
 addConnection(db);
 return id;
}
function afterLastCsvLink(db:Database.Database){
 // Simulate only the future removal service's successful postcondition in a
 // disposable fixture. This PR does NOT implement or expose exclusion/restore.
 db.prepare("UPDATE topstep_csv_journals SET records_json='[]',links_json='{}' WHERE user_id='owner' AND source_name=?").run(account);
 db.prepare("UPDATE csv_import_batches SET status='excluded',excluded_at='2026-12-18' WHERE user_id='owner' AND source_account_key=?").run(account);
}
function annotate(db:Database.Database,id:string){
 db.prepare("UPDATE trades SET comments='Keep note',screenshot='fixture' WHERE id=?").run(id);
 db.prepare("INSERT INTO tags(id,user_id,name,color) VALUES('tag','owner','Review','#112233')").run();
 db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,'tag')").run(id);
 db.prepare(`INSERT INTO projectx_trade_reviews(broker_connection_id,account_id,position_key,execution_fingerprint,revision,review_json,updated_at)
  VALUES(?,44,?,'fixture',1,'{"notes":"Keep review"}','2026-12-18')`).run(connection,positionKey);
}
function assertAnnotations(db:Database.Database,id:string){
 assert.deepEqual(one(db,'SELECT comments,screenshot FROM trades WHERE id=?',id),{comments:'Keep note',screenshot:'fixture'});
 assert.equal(one(db,'SELECT trade_id FROM trade_tags').trade_id,id);
 assert.equal(one(db,'SELECT review_json FROM projectx_trade_reviews').review_json,'{"notes":"Keep review"}');
}

test('CSV-first exact matching records a durable alias, later API-only sync and new CSV evidence reuse it',()=>withDb(db=>{
 const id=csvFirst(db);
 annotate(db,id);
 assert.equal(count(db,'csv_projectx_position_aliases'),0);
 sync(db,legs.slice(0,2)); // incomplete API evidence must not establish an alias
 assert.equal(count(db,'csv_projectx_position_aliases'),0);
 sync(db,legs.slice(2));
 assert.deepEqual(all(db,'SELECT user_id,broker_connection_id,account_id,api_projection_id,journal_trade_id FROM csv_projectx_position_aliases'),
  [{user_id:'owner',broker_connection_id:connection,account_id:44,api_projection_id:apiId,journal_trade_id:id}]);
 assert.equal(one(db,'SELECT projectx_trade_id FROM trades WHERE id=?',id).projectx_trade_id,apiId);
 assertAnnotations(db,id);
 sync(db,[]);
 assert.equal(count(db,'csv_projectx_position_aliases'),1);
 afterLastCsvLink(db);
 const before=sync(db,[]);
 assert.equal(before.newTradesImported,0);
 assert.equal(count(db,'trades'),1);
 assert.equal(one(db,'SELECT id FROM trades').id,id);
 assertAnnotations(db,id);
 // An append-only newly closed unrelated position must not duplicate the alias
 // or re-key the existing row; the unchanged existing-row guard still runs.
 assert.equal(sync(db,later,true).newTradesImported,1);
 assert.equal(count(db,'trades'),2);
 assert.equal(one(db,'SELECT id FROM trades WHERE projectx_trade_id=?',apiId).id,id);
 assertAnnotations(db,id);
 assert.equal(save(db,trades+'\r\n').matched,1);
 assert.equal(count(db,'trades'),2);
 assert.equal(count(db,'csv_projectx_position_aliases'),1);
 assert.equal(one(db,'SELECT id FROM trades WHERE projectx_trade_id=?',apiId).id,id);
 assertAnnotations(db,id);
}));

test('API-first uses native px identity and does not create an alias',()=>withDb(db=>{
 addConnection(db);
 sync(db);
 assert.equal(one(db,'SELECT id FROM trades').id,apiId);
 annotate(db,apiId);
 assert.equal(save(db).matched,1);
 assert.equal(count(db,'csv_projectx_position_aliases'),0);
 afterLastCsvLink(db);
 sync(db,[]);
 assert.equal(sync(db,later,true).newTradesImported,1);
 assert.equal(count(db,'trades'),2);
 assertAnnotations(db,apiId);
}));

test('preview is read-only and failed alias insertion rolls back matched journal and provenance',()=>withDb(db=>{
 const id=csvFirst(db);
 persistLegs(db);
 const before=db.serialize();
 const b=body(trades+'\r\n'),preview=importTopstepFiles(db,'owner',b);
 assert.equal(preview.matched,1);
 assert.deepEqual(db.serialize(),before);
 db.exec("CREATE TRIGGER reject_alias BEFORE INSERT ON csv_projectx_position_aliases BEGIN SELECT RAISE(ABORT,'fixture alias rollback'); END");
 const failed=db.serialize();
 assert.throws(()=>importTopstepFiles(db,'owner',{...b,token:preview.token},true),/fixture alias rollback/);
 assert.deepEqual(db.serialize(),failed);
 db.exec('DROP TRIGGER reject_alias');
 assert.equal(save(db,trades+'\r\n').matched,1);
 assert.equal(count(db,'csv_import_batches'),2);
 assert.equal(count(db,'csv_projectx_position_aliases'),1);
 assert.equal(one(db,'SELECT journal_trade_id FROM csv_projectx_position_aliases').journal_trade_id,id);
}));

test('legacy exact-linked row without alias requires verified full sync, not append-only duplicate',()=>withDb(db=>{
 const id=csvFirst(db);
 sync(db);
 db.prepare('DELETE FROM csv_projectx_position_aliases').run(); // pre-alias installation fixture
 const before=db.serialize();
 assert.throws(()=>sync(db,legs,true),/verified full sync/);
 assert.deepEqual(db.serialize(),before);
 sync(db,[]);
 assert.equal(count(db,'csv_projectx_position_aliases'),1);
 assert.equal(one(db,'SELECT id FROM trades').id,id);
}));

test('conflicting native API row refuses alias creation and sync atomically',()=>withDb(db=>{
 const id=csvFirst(db);
 // Existing native projection is deliberately seeded to prove we never
 // discard it or its annotations even if this CSV match would claim its key.
 db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,
  projectx_source,projectx_trade_id,broker_connection_id,comments)
  VALUES(?,'owner','MGC','2025-02-03','2025-02-03',200,205,3,'projectx',?,?,'Independent note')`).run(apiId,apiId,connection);
 const before=db.serialize();
 assert.throws(()=>sync(db),/Conflicting Topstep journal identity/);
 assert.deepEqual(db.serialize(),before);
 assert.equal(one(db,"SELECT id FROM trades WHERE projectx_source='topstep-csv'").id,id);
}));

test('alias conflict after linking, unsafe history quarantine and corrected history rollback',()=>withDb(db=>{
 const id=csvFirst(db);
 annotate(db,id);
 sync(db);
 afterLastCsvLink(db);
 db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,
  projectx_source,projectx_trade_id,broker_connection_id,comments)
  VALUES(?,'owner','MGC','2025-02-03','2025-02-03',200,205,3,'projectx',?,?,'Native conflict')`).run(apiId,apiId,connection);
 const conflict=db.serialize();
 assert.throws(()=>sync(db,[]),/Conflicting Topstep journal identity/);
 assert.deepEqual(db.serialize(),conflict);
 db.prepare('DELETE FROM trades WHERE id=?').run(apiId);
 // Lost openings cause an unsafe-instrument warning. Retain the alias row
 // using its canonical API prefix, not the tsx row ID.
 const result=sync(db,legs.slice(0,2).map(l=>({...l,voided:true})));
 assert.ok(result.warnings.some(w=>w.includes('Unmatched closing leg')));
 assert.equal(count(db,'trades'),1);
 assertAnnotations(db,id);
 sync(db,legs);
 const before=db.serialize();
 assert.throws(()=>sync(db,legs.map(l=>({...l,voided:true}))),/no longer reconstructed/);
 assert.deepEqual(db.serialize(),before);
 assertAnnotations(db,id);
}));

test('alias lookup is scoped and prevents raw-history clear even without the journal row',()=>withDb(db=>{
 const id=csvFirst(db);
 sync(db);
 addConnection(db,'other','other-connection','Other fixture');
 addConnection(db,'owner','separate-connection','Separate fixture');
 assert.equal(readTopstepPositionAliases(db,'owner',connection,44).get(apiId)?.journalTradeId,id);
 assert.equal(readTopstepPositionAliases(db,'owner',connection,45).size,0);
 assert.equal(readTopstepPositionAliases(db,'other',connection).size,0);
 assert.equal(readTopstepPositionAliases(db,'owner','separate-connection').size,0);
 sync(db,legs,false,'other','other-connection');
 assert.equal(one(db,"SELECT id FROM trades WHERE user_id='other'").id,'px:other-connection:'+positionKey);
 assert.equal(one(db,"SELECT id FROM trades WHERE user_id='owner'").id,id);
 afterLastCsvLink(db);
 assert.throws(()=>clearProjectXImport(db,'owner',connection),/linked Topstep CSV history/);
 db.prepare('DELETE FROM topstep_csv_journals WHERE user_id=? AND source_name=?').run('owner',account);
 assert.equal(hasCsvBinding(db,'owner',connection,44),true);
 assert.equal(hasCsvBinding(db,'owner',connection,45),false);
 const before=db.serialize();
 assert.throws(()=>clearProjectXImport(db,'owner',connection),/linked Topstep CSV history/);
 assert.deepEqual(db.serialize(),before);
}));

test('deleting a CSV-first linked trade works, spares unrelated aliases, and never breaks a later sync or import',()=>withDb(db=>{
 const id=csvFirst(db);
 sync(db);
 assert.equal(count(db,'csv_projectx_position_aliases'),1);
 void bulkDeleteTrades(db,'other',[id]);
 assert.equal(count(db,'trades'),1);assert.equal(count(db,'csv_projectx_position_aliases'),1);
 void deleteTrade(db,'owner',id);
 assert.equal(count(db,'trades'),0);assert.equal(count(db,'csv_projectx_position_aliases'),0);
 // Like any other API trade, a full sync restores the position, once.
 sync(db);
 assert.deepEqual(all(db,'SELECT id FROM trades').map(t=>t.id),[apiId]);
 sync(db);sync(db,later,true);
 assert.equal(count(db,'trades'),2);
 save(db);
 assert.equal(count(db,'trades'),2);
 assert.deepEqual(db.pragma('foreign_key_check'),[]);
}));

test('deleting an unlinked CSV trade before its first API match does not block the sync',()=>withDb(db=>{
 const id=csvFirst(db);
 void deleteTrade(db,'owner',id);
 sync(db);
 assert.deepEqual(all(db,'SELECT id FROM trades').map(t=>t.id),[apiId]);
 assert.equal(count(db,'csv_projectx_position_aliases'),0);
}));
