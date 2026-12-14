import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {ProjectXMarketSessions,marketConnectionKey} from './ProjectXMarketSessions';
import {SharedMarketHub,type MarketAdapter,type AdapterEvent} from './shared-market-hub';
import type {createProjectXMarketAdapter} from './ProjectXSharedMarketAdapter';
function fixture(){
 const db=new Database(':memory:');
 db.exec("CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT); CREATE TABLE projectx_connections(broker_connection_id TEXT PRIMARY KEY,username TEXT,access_token TEXT,token_expires_at TEXT); CREATE TABLE live_provider_settings(broker_connection_id TEXT PRIMARY KEY,enabled INTEGER); INSERT INTO broker_connections VALUES ('one','owner','projectx'),('two','other','projectx');");
 const insert=db.prepare('INSERT INTO projectx_connections VALUES (?,?,?,?)');
 insert.run('one','User','encrypted',new Date(Date.now()+3600000).toISOString());
 insert.run('two','user','other-token',new Date(Date.now()+3600000).toISOString());
 let opened=0,closed=0,emit:(e:AdapterEvent)=>void=()=>{},end:(e:Parameters<Parameters<typeof createProjectXMarketAdapter>[0]['onEnd']>[0])=>void=()=>{},now=1000;
 const factory:typeof createProjectXMarketAdapter=options=>{
  end=options.onEnd;
  const adapter:MarketAdapter={provider:'projectx',maxContracts:12,authorized:()=>options.authorized(),open:async(_scope,_signal,fn)=>{opened++;emit=fn;return {setContracts:async()=>{},close:()=>{closed++;}};}};
  return adapter;
 };
 const sessions=new ProjectXMarketSessions(new SharedMarketHub(),factory,()=>now);
 const input={db,owner:'owner',sourceId:'one',username:'User',encryptedToken:'encrypted',token:'fixture'};
 return {db,sessions,input,opened:()=>opened,closed:()=>closed,terminate:(terminal:'session-revoked'|'rate-limited')=>{end({terminal:{code:terminal,retryAfterMs:90000},reason:'fixture'});emit({kind:'ended'});},advance:(ms:number)=>{now+=ms;}};
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('stable provider session outlives a browser lease and rejects alias ownership',async()=>{
 const f=fixture();try{
 const chart=f.sessions.acquire(f.input,['A'],()=>true,()=>{})!;
 assert.ok(await chart.ready);
 const scanner=f.sessions.acquire({...f.input,username:' user '},['A'],()=>true,()=>{})!;
 assert.ok(await scanner.ready);assert.equal(f.opened(),1);
 assert.equal(f.sessions.acquire({...f.input,owner:'other',sourceId:'two',encryptedToken:'other-token'},['A'],()=>true,()=>{}),null);
 chart.release();await flush();assert.equal(f.closed(),0);
 scanner.release();await flush();assert.equal(f.closed(),1);
 }finally{f.sessions.close();f.db.close();}
});
test('shared cooldown survives lease release; rejected token invalidation is conditional',async()=>{
 const f=fixture();try{
 const chart=f.sessions.acquire(f.input,['A'],()=>true,()=>{})!;
 assert.ok(await chart.ready);
 f.terminate('rate-limited');assert.equal(chart.end()?.terminal?.code,'rate-limited');
 chart.release();await flush();
 assert.equal(f.sessions.cooldown(marketConnectionKey('user')),90000);
 assert.equal(f.sessions.acquire(f.input,['A'],()=>true,()=>{}),null);
 f.advance(90001);
 const scan=f.sessions.acquire(f.input,['A'],()=>true,()=>{})!;assert.ok(await scan.ready);
 f.db.prepare("UPDATE projectx_connections SET access_token='new' WHERE broker_connection_id='one'").run();
 f.terminate('session-revoked');
 const row=f.db.prepare("SELECT access_token,token_expires_at FROM projectx_connections WHERE broker_connection_id='one'").get() as {access_token:string;token_expires_at:string};
 assert.equal(row.access_token,'new');assert.ok(Date.parse(row.token_expires_at)>Date.now());
 scan.release();await flush();
 }finally{f.sessions.close();f.db.close();}
});
test('disabled provider and expired token refuse background or browser leases',async()=>{
 const f=fixture();try{
 f.db.exec("INSERT INTO live_provider_settings VALUES ('one',0)");
 assert.equal(f.sessions.acquire(f.input,['A'],()=>true,()=>{}),null);
 f.db.exec("UPDATE live_provider_settings SET enabled=1; UPDATE projectx_connections SET token_expires_at='1970-01-01T00:00:00.000Z'");
 assert.equal(f.sessions.acquire(f.input,['A'],()=>true,()=>{}),null);
 assert.equal(f.opened(),0);
 }finally{f.sessions.close();f.db.close();}
});

test('two browser consumers and scanner receive the same market feed; one browser disconnect does not close it',async()=>{
 const f=fixture();try{
 const phone=f.sessions.acquire(f.input,['A'],()=>true,()=>{})!;assert.ok(await phone.ready);
 const desktop=f.sessions.acquire(f.input,['A'],()=>true,()=>{})!;assert.ok(await desktop.ready);
 const scanner=f.sessions.acquire(f.input,['A'],()=>true,()=>{})!;assert.ok(await scanner.ready);
 assert.equal(f.opened(),1);desktop.release();await flush();assert.equal(f.closed(),0);
 phone.release();await flush();assert.equal(f.closed(),0);scanner.release();await flush();assert.equal(f.closed(),1);
 }finally{f.sessions.close();f.db.close();}
});
