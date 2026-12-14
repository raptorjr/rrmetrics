import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {ProjectXBackgroundImport} from './ProjectXBackgroundImport';
import {SharedProjectXUserSessions} from './ProjectXUserSessions';
import type {connectUserMirror} from './ProjectXUserMirror';
import {readImportWake} from './ProjectXImportWake';
test('opted-in journal consumer owns one hub without a browser and releases it when disabled',async()=>{
 const db=new Database(':memory:');
 db.exec(`CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT,last_sync_time TEXT);
 CREATE TABLE projectx_connections(broker_connection_id TEXT,username TEXT,access_token TEXT,token_expires_at TEXT,selected_accounts TEXT,copytrade_config TEXT,auto_sync_enabled INTEGER,auto_sync_events_enabled INTEGER,api_key TEXT);
 CREATE TABLE live_provider_settings(broker_connection_id TEXT,enabled INTEGER);
 CREATE TABLE projectx_import_wake(source_id TEXT PRIMARY KEY,generation INTEGER,pending INTEGER,due_ms INTEGER,earliest_trade_ms INTEGER,last_signature TEXT,full_retry_after_ms INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE projectx_import_evidence(source_id TEXT,account_id INTEGER,trade_id INTEGER,signature TEXT,PRIMARY KEY(source_id,account_id,trade_id));
 INSERT INTO broker_connections VALUES('one','owner','projectx',NULL);`);
 db.prepare('INSERT INTO projectx_connections VALUES(?,?,?,?,?,?,?,?,?)').run('one','fixture','encrypted',new Date(Date.now()+3600000).toISOString(),'[7]',null,1,0,'key');
 let opens=0,closes=0;let emit:(target:string,args:unknown)=>void=()=>{};
 const connect:typeof connectUserMirror=async(_token,ids,_signal,event)=>{assert.deepEqual(ids,[7]);opens++;emit=event;let open=true;return {invoke:async()=>{},close:()=>{if(open)closes++;open=false;},isOpen:()=>open};};
 const sessions=new SharedProjectXUserSessions(connect);
 const runtime=new ProjectXBackgroundImport(db,'fixture',sessions,()=>true,async()=> 'token');
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 try{
 await runtime.poll();assert.equal(opens,0);
 db.exec('UPDATE projectx_connections SET auto_sync_events_enabled=1');
 await runtime.poll();await settle();
 assert.equal(opens,1);assert.equal(runtime.healthy('one'),true);assert.equal(readImportWake(db,'one')?.pending,1);
 emit('GatewayUserTrade',[{id:1,accountId:7,contractId:'CON.F.US.MGC.G27',creationTimestamp:new Date().toISOString(),price:3800,side:0,size:1,voided:false,orderId:10}]);
 assert.equal(readImportWake(db,'one')?.generation,3);
 emit('GatewayUserTrade',[{}]);assert.equal(runtime.healthy('one'),false);
 await runtime.poll();assert.equal(opens,1);
 db.exec('UPDATE projectx_connections SET auto_sync_events_enabled=0');
 await runtime.poll();assert.equal(closes,1);assert.equal(runtime.healthy('one'),false);
 }finally{runtime.close();sessions.close();db.close();}
});
