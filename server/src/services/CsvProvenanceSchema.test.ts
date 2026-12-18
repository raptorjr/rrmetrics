import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
const start='-- CSV PROVENANCE SCHEMA BEGIN (TopstepX production, phase 1)';
const end='-- CSV PROVENANCE SCHEMA END';
const beginAt=schema.indexOf(start),endAt=schema.indexOf(end);
assert.ok(beginAt>=0&&endAt>beginAt,'additive migration block exists');
const previousSchema=schema.slice(0,beginAt)+schema.slice(endAt+end.length);
const newTables=['csv_import_batches','csv_source_record_versions','csv_batch_records','csv_projectx_position_aliases'];
const time='2026-12-11T10:00:00.000Z',exit='2026-12-11T10:01:00.000Z';
const provider='topstepx',account='Fixture XFA',orders='TopstepX Orders',trades='TopstepX Trades';
const positionKey='px:44:CON.F.US.MGC.G27:1';
const apiId='px:fixture-connection:'+positionKey;
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');

function dbWithSchema(sql=schema){
 const db=new Database(':memory:');
 db.pragma('foreign_keys=ON');
 db.exec(sql);
 return db;
}
function seedCore(db:Database.Database){
 const profile=db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)');
 profile.run('owner','owner@example.invalid','fixture');
 profile.run('other','other@example.invalid','fixture');
 const connection=db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES(?,?,'projectx')");
 connection.run('fixture-connection','owner');
 connection.run('second-connection','owner');
 connection.run('other-connection','other');
 const row=db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions,
  projectx_trade_id,projectx_source,broker_connection_id,account,tradovate_source,comments)
  VALUES(?,?,'MGC',?,?,100,102,2,37,40,2,1,?,?,?,?,?,'existing note')`);
 const add=(id:string,user:string,api:string|null,source:string|null,conn:string|null,name=account,tradovate='manual')=>
  row.run(id,user,time,exit,api,source,conn,name,tradovate);
 add('tsx:csv-first','owner',apiId,'projectx','fixture-connection');
 add('tsx:csv-second','owner','px:second-connection:'+positionKey,'projectx','second-connection');
 add('tsx:csv-other','other','px:other-connection:'+positionKey,'projectx','other-connection');
 add('tsx:csv-only','owner',null,'topstep-csv',null,'Fixture CSV Only');
 add('native-api','owner','px:fixture-connection:px:44:CON.F.US.MGC.G27:9','projectx','fixture-connection');
 add('manual','owner',null,null,null,'Manual');
 add('tradezella','owner',null,null,null,'TZ','tradezella');
 add('csv-test','owner',null,null,null,'CSV TEST','csv-test');
}
function seedExistingHistory(db:Database.Database){
 seedCore(db);
 // Simulate an existing installation with an older boot-added column too.
 db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_started_at TEXT');
 db.prepare('INSERT INTO projectx_connections(id,broker_connection_id,selected_accounts,account_settings,auto_sync_started_at) VALUES(?,?,?,?,?)')
  .run('fixture-px','fixture-connection','[44]',JSON.stringify({44:{accountName:account,displayName:'Friendly name',type:'xfa',currencyCode:'USD'}}),time);
 const record={provider,format:trades,account,id:'trade-1',contract:'MGCG7',entryTime:Date.parse(time),exitTime:Date.parse(exit),
  entryPrice:100,exitPrice:102,size:2,direction:1,gross:40,fees:2,commissions:1};
 const settings={feeMode:'separate',costs:{[JSON.stringify([account,'MGC'])]:{fee:0.5,commission:0.25}}};
 db.prepare('INSERT INTO topstep_csv_journals(user_id,source_name,connection_id,account_id,records_json,settings_json,links_json,updated_at) VALUES(?,?,?,?,?,?,?,?)')
  .run('owner',account,'fixture-connection',44,JSON.stringify([record]),JSON.stringify(settings),
   JSON.stringify({fixture:{id:'tsx:csv-first',api:apiId,cost:'api'}}),time);
 db.prepare('INSERT INTO csv_test_accounts(id,user_id,source_name,display_name,fee_mode,costs_json,records_json,updated_at) VALUES(?,?,?,?,?,?,?,?)')
  .run('legacy-test','owner',account,'CSV TEST','separate',JSON.stringify(settings.costs),JSON.stringify([record]),time);
 db.prepare("UPDATE trades SET csv_test_account_id='legacy-test' WHERE id='csv-test'").run();
 db.prepare('INSERT INTO csv_provider_help(user_id,provider) VALUES(?,?)').run('owner',provider);
 const leg={id:1,accountId:44,contractId:'CON.F.US.MGC.G27',creationTimestamp:time,price:100,profitAndLoss:null,
  fees:1,commissions:0.5,side:0,size:2,voided:false,orderId:1,fillId:1};
 db.prepare('INSERT INTO projectx_trade_legs(broker_connection_id,account_id,trade_id,contract_id,creation_timestamp,raw_json,updated_at) VALUES(?,?,?,?,?,?,?)')
  .run('fixture-connection',44,leg.id,leg.contractId,time,JSON.stringify(leg),time);
 db.prepare('INSERT INTO projectx_trade_reviews(broker_connection_id,account_id,position_key,execution_fingerprint,revision,review_json,updated_at) VALUES(?,?,?,?,?,?,?)')
  .run('fixture-connection',44,positionKey,'fixture-review',1,'{"notes":"Keep this review"}',time);
 db.prepare('INSERT INTO managed_accounts(id,user_id,provider,source_key,connection_id,source_account_id,source_name,display_name) VALUES(?,?,?,?,?,?,?,?)')
  .run('managed','owner','projectx','fixture-connection:44','fixture-connection','44',account,'Friendly name');
 db.prepare('INSERT INTO tags(id,user_id,name,color) VALUES(?,?,?,?)').run('tag','owner','Review','#112233');
 db.prepare('INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,?)').run('tsx:csv-first','tag');
 db.prepare('INSERT INTO daily_notes(id,user_id,date,content) VALUES(?,?,?,?)').run('note','owner','2026-12-11','Keep my notes');
 db.prepare('INSERT INTO tradezella_accounts(id,user_id,source_account_name,display_name) VALUES(?,?,?,?)').run('tz','owner','TZ source','TZ');
 db.prepare('INSERT INTO tradezella_imported_trades(id,user_id,source_account_name,source_fingerprint,source_row,trade_id) VALUES(?,?,?,?,?,?)')
  .run('tz-map','owner','TZ source','existing-fingerprint',2,'tradezella');
 db.prepare('INSERT INTO tradezella_cleared_trades(user_id,source_account_name,source_fingerprint) VALUES(?,?,?)')
  .run('owner','TZ source','previously-cleared');
}
function tableNames(db:Database.Database){
 return (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {name:string}[]).map(r=>r.name);
}
function rows(db:Database.Database,names:string[]){
 return Object.fromEntries(names.map(name=>[name,db.prepare('SELECT * FROM "'+name.replace(/"/g,'""')+'"').all().map(row=>JSON.stringify(row)).sort()]));
}
function schemaObjects(db:Database.Database){
 return db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all() as {type:string;name:string;tbl_name:string;sql:string|null}[];
}
function batch(db:Database.Database,id:string,content:string,user='owner',source=account,format=orders,file=id+'.csv',p=provider){
 db.prepare(`INSERT INTO csv_import_batches(id,user_id,provider,source_account_key,format,filename,content_sha256,byte_count,normalized_sha256,
  adapter_version,mapping_sha256,source_row_count) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
  .run(id,user,p,source,format,file,sha(content),Buffer.byteLength(content),sha(content+'normalized'),'fixture-v1',sha('mapping'),2);
}
function version(db:Database.Database,id:string,status:string,user='owner',source=account,format=orders,p=provider,protectedBaseline=0){
 const payload=JSON.stringify({provider:p,format,account:source,id:'record-1',status});
 db.prepare(`INSERT INTO csv_source_record_versions(id,user_id,provider,source_account_key,format,record_key,payload_sha256,payload_json,protected_pre_provenance)
  VALUES(?,?,?,?,?,?,?,?,?)`).run(id,user,p,source,format,'record-1',sha(payload),payload,protectedBaseline);
}
function member(db:Database.Database,b:string,v:string,row=2,user='owner',source=account,format=orders,p=provider){
 db.prepare(`INSERT INTO csv_batch_records(batch_id,source_record_version_id,user_id,provider,source_account_key,format,source_row)
  VALUES(?,?,?,?,?,?,?)`).run(b,v,user,p,source,format,row);
}
function alias(db:Database.Database,id='tsx:csv-first',user='owner',conn='fixture-connection',key=positionKey,accountId=44){
 db.prepare(`INSERT INTO csv_projectx_position_aliases(user_id,broker_connection_id,account_id,api_projection_id,journal_trade_id)
  VALUES(?,?,?,?,?)`).run(user,conn,accountId,'px:'+conn+':'+key,id);
}
function exclude(db:Database.Database,id:string){
 db.prepare("UPDATE csv_import_batches SET status='excluded',excluded_at=? WHERE id=?").run(time,id);
}

test('CSV provenance upgrade is additive, idempotent and leaves all existing rows and schema objects unchanged',()=>{
 const db=dbWithSchema(previousSchema);
 try{
  seedExistingHistory(db);
  const oldTables=tableNames(db),before=rows(db,oldTables),oldObjects=schemaObjects(db);
  assert.ok(newTables.every(name=>!oldTables.includes(name)));
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  // Same schema execution used by getDb() for an existing database.
  db.exec(schema);
  assert.deepEqual(rows(db,oldTables),before);
  for(const object of oldObjects)assert.deepEqual(schemaObjects(db).find(o=>o.type===object.type&&o.name===object.name),object);
  assert.deepEqual(rows(db,newTables),Object.fromEntries(newTables.map(name=>[name,[]])));
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  const upgradedObjects=schemaObjects(db);
  db.exec(schema);
  assert.deepEqual(rows(db,oldTables),before);
  assert.deepEqual(schemaObjects(db),upgradedObjects);
  assert.deepEqual(rows(db,newTables),Object.fromEntries(newTables.map(name=>[name,[]])));
 }finally{db.close();}
});

test('CSV provenance tracks overlapping files and order versions without changing provider trade identity',()=>{
 const db=dbWithSchema();
 try{
  seedCore(db);
  const tradesBefore=rows(db,['trades']);
  batch(db,'a','first export'); batch(db,'b','second export');
  version(db,'working','Working','owner',account,orders,provider,1);
  version(db,'filled','Filled');
  member(db,'a','working'); member(db,'a','working',3); member(db,'b','working'); member(db,'b','filled',3);
  assert.throws(()=>member(db,'a','filled'),/UNIQUE constraint failed/);
  assert.throws(()=>version(db,'duplicate-version','Working'),/UNIQUE constraint failed/);
  assert.throws(()=>batch(db,'renamed','first export','owner',account,orders,'new-name.csv'),/UNIQUE constraint failed/);
  batch(db,'different-version','different bytes','owner',account,orders,'a.csv');
  batch(db,'other-account','first export','owner','Other account');
  batch(db,'other-profile','first export','other');
  // Same record version in two files is supported independently.
  const active=db.prepare(`SELECT DISTINCT v.id FROM csv_source_record_versions v
   LEFT JOIN csv_batch_records m ON m.source_record_version_id=v.id
   LEFT JOIN csv_import_batches b ON b.id=m.batch_id
   WHERE v.protected_pre_provenance=1 OR b.status='active' ORDER BY v.id`);
  assert.deepEqual(active.all(),[{id:'filled'},{id:'working'}]);
  exclude(db,'b');
  assert.deepEqual(active.all(),[{id:'working'}]);
  assert.throws(()=>batch(db,'auto-reimport','second export'),/UNIQUE constraint failed/);
  exclude(db,'a');
  assert.deepEqual(active.all(),[{id:'working'}]); // protected pre-provenance evidence
  db.prepare("UPDATE csv_import_batches SET status='active',excluded_at=NULL WHERE id='b'").run();
  assert.deepEqual(active.all(),[{id:'filled'},{id:'working'}]);
  assert.deepEqual(rows(db,['trades']),tradesBefore);
  const saved=rows(db,newTables);
  db.exec(schema);
  assert.deepEqual(rows(db,newTables),saved);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('CSV provenance foreign keys reject cross-owner, cross-account, cross-provider and cross-format memberships',()=>{
 const db=dbWithSchema();
 try{
  seedCore(db);
  batch(db,'a','first export'); version(db,'v','Working'); member(db,'a','v');
  version(db,'other','Working','other');
  version(db,'account','Working','owner','Other account');
  version(db,'format','Working','owner',account,trades);
  version(db,'provider','Working','owner',account,orders,'other-adapter');
  for(const v of ['other','account','format','provider','missing'])assert.throws(()=>member(db,'a',v,3),/FOREIGN KEY constraint failed/);
  assert.throws(()=>member(db,'a','other',3,'other'),/FOREIGN KEY constraint failed/);
  assert.throws(()=>member(db,'missing','v',3),/FOREIGN KEY constraint failed/);
  assert.throws(()=>db.prepare("DELETE FROM csv_source_record_versions WHERE id='v'").run(),/FOREIGN KEY constraint failed/);
  assert.throws(()=>db.prepare("UPDATE csv_import_batches SET status='excluded' WHERE id='a'").run(),/CHECK constraint failed/);
  assert.throws(()=>db.prepare("UPDATE csv_import_batches SET content_sha256='invalid' WHERE id='a'").run(),/CHECK constraint failed/);
  assert.throws(()=>db.prepare("UPDATE csv_import_batches SET content_sha256=? WHERE id='a'").run('g'.repeat(64)),/CHECK constraint failed/);
  assert.throws(()=>db.prepare("UPDATE csv_import_batches SET filename='private/path.csv' WHERE id='a'").run(),/CHECK constraint failed/);
  assert.throws(()=>db.prepare("UPDATE csv_source_record_versions SET payload_json='[]' WHERE id='v'").run(),/CHECK constraint failed/);
  assert.throws(()=>member(db,'a','v',1),/CHECK constraint failed/);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('CSV-first API alias storage preserves the tsx journal ID independently of batch exclusion',()=>{
 const db=dbWithSchema();
 try{
  seedCore(db); batch(db,'a','first export'); version(db,'v','Filled'); member(db,'a','v');
  const before=rows(db,['trades']);
  // Even before any alias exists, a different API position/account cannot claim this row.
  assert.throws(()=>alias(db,'tsx:csv-first','owner','fixture-connection','px:45:CON.F.US.MGC.G27:1',45),/FOREIGN KEY constraint failed/);
  assert.throws(()=>alias(db,'tsx:csv-first','owner','fixture-connection','px:44:CON.F.US.MGC.G27:2'),/FOREIGN KEY constraint failed/);
  alias(db);
  assert.throws(()=>alias(db),/UNIQUE constraint failed/);
  // The same tsx row cannot be claimed by another API key.
  assert.throws(()=>alias(db,'tsx:csv-first','owner','fixture-connection','px:44:CON.F.US.MGC.G27:2'),/UNIQUE constraint failed/);
  // Account and API key must agree, and only CSV-first row IDs are eligible.
  assert.throws(()=>alias(db,'tsx:csv-first','owner','fixture-connection',positionKey,45),/CHECK constraint failed/);
  assert.throws(()=>alias(db,'native-api','owner','fixture-connection'),/CHECK constraint failed/);
  assert.throws(()=>alias(db,'tsx:csv-other','owner','fixture-connection','px:44:CON.F.US.MGC.G27:3'),/FOREIGN KEY constraint failed/);
  assert.throws(()=>alias(db,'tsx:csv-second','owner','fixture-connection','px:44:CON.F.US.MGC.G27:3'),/FOREIGN KEY constraint failed/);
  assert.throws(()=>alias(db,'tsx:csv-only','owner','fixture-connection','px:44:CON.F.US.MGC.G27:3'),/FOREIGN KEY constraint failed/);
  assert.throws(()=>alias(db,'tsx:csv-other','owner','other-connection'),/FOREIGN KEY constraint failed/);
  alias(db,'tsx:csv-other','other','other-connection'); alias(db,'tsx:csv-second','owner','second-connection');
  exclude(db,'a');
  const stored=db.prepare('SELECT journal_trade_id FROM csv_projectx_position_aliases WHERE user_id=? AND broker_connection_id=? AND account_id=? AND api_projection_id=?');
  assert.deepEqual(stored.get('owner','fixture-connection',44,apiId),{journal_trade_id:'tsx:csv-first'});
  assert.deepEqual(rows(db,['trades']),before); // no re-key, duplicate, cost change, or note loss
  assert.throws(()=>db.prepare("DELETE FROM trades WHERE id='tsx:csv-first'").run(),/FOREIGN KEY constraint failed/);
  assert.throws(()=>db.prepare("DELETE FROM broker_connections WHERE id='fixture-connection'").run(),/FOREIGN KEY constraint failed/);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('new provenance writes roll back atomically and respect profile ownership on cleanup',()=>{
 const db=dbWithSchema();
 try{
  seedCore(db);
  const baseline=rows(db,newTables.concat('trades'));
  assert.throws(db.transaction(()=>{
   batch(db,'a','first export'); version(db,'v','Working'); member(db,'a','v'); alias(db);
   member(db,'a','missing',3);
  }),/FOREIGN KEY constraint failed/);
  assert.deepEqual(rows(db,newTables.concat('trades')),baseline);
  db.transaction(()=>{batch(db,'a','first export');version(db,'v','Working');member(db,'a','v');alias(db);})();
  batch(db,'b','first export','other');version(db,'w','Working','other');member(db,'b','w',2,'other');
  alias(db,'tsx:csv-other','other','other-connection');
  db.prepare("DELETE FROM profiles WHERE id='owner'").run();
  for(const table of newTables){
   assert.equal((db.prepare('SELECT COUNT(*) AS count FROM '+table+' WHERE user_id=?').get('owner') as {count:number}).count,0);
   assert.equal((db.prepare('SELECT COUNT(*) AS count FROM '+table+' WHERE user_id=?').get('other') as {count:number}).count,1);
  }
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM trades WHERE id='tsx:csv-other'").get() as {count:number}).count,1);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});
