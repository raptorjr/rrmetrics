import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {DeviceAuthStore} from './device-auth-store';
import {ProjectXMarketSessions} from './ProjectXMarketSessions';
import {SharedMarketHub,type AdapterEvent} from './shared-market-hub';
import {BackgroundMarketContinuity,validContinuityContracts} from './ProjectXBackgroundMarketContinuity';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('explicit background grant holds the exact delivery with no browser, shares source, and stops on credential revocation',async()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec(`CREATE TABLE profiles(id TEXT PRIMARY KEY);INSERT INTO profiles VALUES ('owner'),('other');
 CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT);INSERT INTO broker_connections VALUES ('source','owner','projectx');
 CREATE TABLE projectx_connections(broker_connection_id TEXT PRIMARY KEY,username TEXT,access_token TEXT,token_expires_at TEXT);
 CREATE TABLE live_provider_settings(broker_connection_id TEXT PRIMARY KEY,enabled INTEGER);
 CREATE TABLE projectx_market_contracts(broker_connection_id TEXT,contract_id TEXT,name TEXT,last_active INTEGER);
 INSERT INTO projectx_market_contracts VALUES ('source','A','A',1),('source','B','B',0);`);
 db.prepare('INSERT INTO projectx_connections VALUES (?,?,?,?)').run('source','user','encrypted',new Date(Date.now()+3600000).toISOString());
 const site={origin:'https://rr.example.test',rpId:'rr.example.test'};
 const devices=new DeviceAuthStore(db);devices.registerVerified('owner',{...site,id:'device',name:'Fixture',publicKey:new Uint8Array([1]),counter:0});
 let now=61000,opened=0,closed=0,emit:(e:AdapterEvent)=>void=()=>{};
 const sessions=new ProjectXMarketSessions(new SharedMarketHub(()=>now),options=>({provider:'projectx',maxContracts:12,authorized:()=>options.authorized(),open:async(_scope,_signal,fn)=>{
  opened++;emit=fn;return {setContracts:async()=>{},close:()=>{closed++;}};
 }}),()=>now);
 const runtime=new BackgroundMarketContinuity(db,'fixture',sessions,()=>site.origin,()=>true,async()=> 'fixture',()=>now);
 const input={db,owner:'owner',sourceId:'source',username:'user',encryptedToken:'encrypted',token:'fixture'};
 try{
  await runtime.poll();assert.equal(opened,0);
  assert.equal(runtime.set('other','source','device',site.origin,['A']),false);
  assert.equal(runtime.set('owner','source','device',site.origin,['B']),false);
  assert.equal(runtime.set('owner','source','device',site.origin,['A']),true);
  await runtime.poll();await flush();assert.equal(runtime.status('owner','source').state,'listening');assert.equal(opened,1);
  const browser=sessions.acquire(input,['A'],()=>true,()=>{})!;assert.ok(await browser.ready);
  browser.release();await flush();assert.equal(closed,0);
  for(const [ms,price] of [[125000,100],[185000,101],[245000,102]]){now=ms;emit({kind:'data',contractId:'A',trades:[{ms,price,volume:1}]});}
  const resumed=sessions.acquire(input,['A'],()=>true,()=>{})!;assert.ok(await resumed.ready);
  assert.deepEqual(resumed.snapshot('A')?.bars.map(b=>b.close),[100,101,102]);assert.equal(opened,1);
  resumed.release();await flush();
  db.prepare('DELETE FROM device_auth_credentials WHERE id=?').run('device');
  await runtime.poll();await flush();assert.equal(runtime.status('owner','source').state,'disabled');assert.equal(closed,1);
 }finally{runtime.close();sessions.close();await flush();db.close();}
});
test('background selection is bounded, exact and explicit',()=>{
 assert.equal(validContinuityContracts([]),true);
 assert.equal(validContinuityContracts(['A','A']),false);
 assert.equal(validContinuityContracts([' A']),false);
 assert.equal(validContinuityContracts(Array.from({length:7},(_,i)=>String(i))),false);
});
