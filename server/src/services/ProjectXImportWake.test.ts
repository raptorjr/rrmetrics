import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {recordImportWake,readImportWake,acknowledgeImportWake,decideImportWake,confirmImportWake,recordImportGap,deferImportWake} from './ProjectXImportWake';
const now=Date.parse('2026-12-14T12:00:00Z'),iso=(n:number)=>new Date(n).toISOString();
function fixture(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec(`CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT);
 CREATE TABLE projectx_connections(broker_connection_id TEXT PRIMARY KEY,auto_sync_enabled INTEGER,auto_sync_events_enabled INTEGER,selected_accounts TEXT,copytrade_config TEXT,access_token TEXT,token_expires_at TEXT,api_key TEXT);
 CREATE TABLE projectx_import_wake(source_id TEXT PRIMARY KEY REFERENCES broker_connections(id) ON DELETE CASCADE,generation INTEGER NOT NULL,pending INTEGER NOT NULL,due_ms INTEGER NOT NULL,earliest_trade_ms INTEGER NOT NULL,last_signature TEXT NOT NULL,full_retry_after_ms INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE projectx_import_evidence(source_id TEXT REFERENCES projectx_import_wake(source_id) ON DELETE CASCADE,account_id INTEGER,trade_id INTEGER,signature TEXT,PRIMARY KEY(source_id,account_id,trade_id));
 CREATE TABLE projectx_trade_legs(broker_connection_id TEXT,account_id INTEGER,trade_id INTEGER,raw_json TEXT,PRIMARY KEY(broker_connection_id,account_id,trade_id));
 INSERT INTO broker_connections VALUES('one','owner','projectx'),('other','other','projectx');`);
 db.prepare('INSERT INTO projectx_connections VALUES(?,?,?,?,?,?,?,?)').run('one',1,1,'[7]',null,'fixture',iso(now+3600000),'encrypted');
 return db;
}
const trade={id:1,accountId:7,contractId:'CON.F.US.MGC.G27',creationTimestamp:iso(now-1000),price:3800,profitAndLoss:null,fees:1,commissions:0,side:0,size:1,voided:false,orderId:10,fillId:null};
const schedule={auto_sync_enabled:true,auto_sync_events_enabled:true,auto_sync_next_at:iso(now+300000),auto_sync_last_attempt_at:null,auto_sync_last_error:null,token_expires_at:iso(now+3600000)};
test('authorized executions wake only the selected journal source; replay and order events do not',()=>{
 const db=fixture();try{
 const record=(args:unknown,target='GatewayUserTrade',owner='owner',version='fixture')=>recordImportWake(db,owner,'one',version,[7,8],target,args,now);
 assert.equal(record([trade],'GatewayUserOrder'),false);
 assert.equal(record([trade],'GatewayUserTrade','other'),false);
 assert.equal(record([trade],'GatewayUserTrade','owner','stale'),false);
 assert.equal(record([{...trade,accountId:8}]),false);
 assert.equal(record([{...trade,price:'bad'}]),false);
 assert.ok(record([trade]));
 assert.equal(record([trade]),false);
 assert.equal(readImportWake(db,'one')?.generation,1);
 assert.equal(decideImportWake(schedule,readImportWake(db,'one'),now).due,false);
 assert.equal(decideImportWake(schedule,readImportWake(db,'one'),now+5000).trigger,'execution');
 assert.ok(record([{...trade,voided:true}]));
 assert.equal(readImportWake(db,'one')?.generation,2);
 assert.equal(acknowledgeImportWake(db,'one',1),false);
 assert.ok(acknowledgeImportWake(db,'one',2));
 assert.equal(readImportWake(db,'one')?.pending,0);
 assert.equal(record([{...trade,voided:true}]),false);
 db.prepare('UPDATE projectx_connections SET auto_sync_enabled=0').run();
 assert.equal(record([{...trade,id:2}]),false);
 db.prepare("DELETE FROM broker_connections WHERE id='one'").run();
 assert.equal(readImportWake(db,'one'),null);
 }finally{db.close();}
});
test('durable wake survives a reader restart and never bypasses errors or recent attempts',()=>{
 const db=fixture();try{
 assert.ok(recordImportWake(db,'owner','one','fixture',[7],'GatewayUserTrade',[{...trade,creationTimestamp:iso(now-2*86400000)}],now));
 const wake=readImportWake(db,'one');
 assert.equal(decideImportWake(schedule,wake,now+5000).fullHistory,true);
 assert.equal(decideImportWake({...schedule,auto_sync_last_attempt_at:iso(now)},wake,now+5000).due,false);
 assert.equal(decideImportWake({...schedule,auto_sync_last_error:'rate limited'},wake,now+60000).due,false);
 assert.equal(decideImportWake({...schedule,token_expires_at:iso(now)},wake,now+60000).due,false);
 assert.equal(decideImportWake({...schedule,auto_sync_enabled:false},wake,now+400000).due,false);
 assert.equal(decideImportWake(schedule,null,now+300000).trigger,'scheduled');
 assert.equal(decideImportWake(schedule,wake,now+300000).generation,1);
 }finally{db.close();}
});

test('stream imports retain pending evidence until the canonical REST leg is actually stored',()=>{
 const db=fixture();try{
 recordImportWake(db,'owner','one','fixture',[7],'GatewayUserTrade',[trade],now);
 assert.equal(confirmImportWake(db,'one',1,false,now),false);
 db.prepare('INSERT INTO projectx_trade_legs VALUES(?,?,?,?)').run('one',7,trade.id,JSON.stringify(trade));
 assert.equal(confirmImportWake(db,'one',1,false,now),true);
 const recent={...schedule,auto_sync_next_at:iso(now+300000),auto_sync_last_attempt_at:iso(now)};
 assert.equal(decideImportWake(recent,readImportWake(db,'one'),now+300000,true).due,false);
 assert.equal(decideImportWake(recent,readImportWake(db,'one'),now+300000,false).due,true);
 assert.equal(decideImportWake(recent,readImportWake(db,'one'),now+3600000,true).due,true);
 recordImportGap(db,'one',now-2*86400000,now);
 assert.equal(decideImportWake(recent,readImportWake(db,'one'),now+300000,true).fullHistory,true);
 assert.equal(confirmImportWake(db,'one',2,false,now),false);
 deferImportWake(db,'one',2,now+300000,true,now);
 assert.equal(decideImportWake(recent,readImportWake(db,'one'),now+300000,true).fullHistory,false);
 assert.equal(decideImportWake(recent,readImportWake(db,'one'),now+3600000,true).fullHistory,true);
 assert.equal(confirmImportWake(db,'one',2,true,now),true);
 }finally{db.close();}
});

test('disabling live imports leaves ordinary polling and never accelerates from pending evidence',()=>{
 const db=fixture();try{
 recordImportWake(db,'owner','one','fixture',[7],'GatewayUserTrade',[trade],now);
 const disabled={...schedule,auto_sync_events_enabled:false};
 assert.equal(decideImportWake(disabled,readImportWake(db,'one'),now+5000,true).due,false);
 assert.equal(decideImportWake(disabled,readImportWake(db,'one'),now+300000,true).trigger,'scheduled');
 db.exec('UPDATE projectx_connections SET auto_sync_events_enabled=0');
 assert.equal(recordImportWake(db,'owner','one','fixture',[7],'GatewayUserTrade',[{...trade,id:2}],now),false);
 }finally{db.close();}
});
