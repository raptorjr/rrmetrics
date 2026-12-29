import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {DeviceAuthStore} from './device-auth-store';
import {LevelAlertStore} from './level-alert-store';
import {MonitorGrantStore,BackgroundAlertMonitor,type MonitorResolver} from './level-alert-monitor';
import type {MarketNotice} from './shared-market-hub';
const origin='https://rr.example',market={provider:'projectx',sourceId:'one',contractId:'A'};
function fixture(onCrossing?:ConstructorParameters<typeof BackgroundAlertMonitor>[6]){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'),('other'); CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT); INSERT INTO broker_connections VALUES ('one','owner','projectx');");
 const devices=new DeviceAuthStore(db);
 devices.registerVerified('owner',{id:'device',name:'phone',origin,rpId:'rr.example',publicKey:Uint8Array.from([1]),counter:0});
 const grants=new MonitorGrantStore(db),alerts=new LevelAlertStore(db);
 const id=alerts.create('owner',{market,name:'High',direction:'above',level:100})!;
 let subscribed=0,released=0,authorized=true,replaced=false,currentOrigin:string|null=origin,now=1000;
 let sink:(n:MarketNotice)=>void=()=>{};
 const resolve:MonitorResolver=async(_grant,desired)=>({version:'fixture',contracts:desired,authorized:()=>authorized,acquire:(_ids,allowed,notice)=>{
  subscribed++;sink=n=>{if(allowed())notice(n);};return {ready:Promise.resolve(true),release:()=>{released++;},replaced:()=>replaced};
 }});
 const monitor=new BackgroundAlertMonitor(grants,alerts,()=>currentOrigin,resolve,()=>now,60000,onCrossing);
 return {db,devices,grants,alerts,id,monitor,enable:()=>grants.enable('owner','projectx','one','device',origin),subscribed:()=>subscribed,released:()=>released,
  tick:(sequence:number,price:number,ms=now)=>sink({kind:'data',market,trades:[{market,epoch:'e',sequence,ms,price,volume:1}]}),
  end:()=>sink({kind:'ended'}),replace:()=>{replaced=true;},changeOrigin:()=>{currentOrigin='https://other.example';},revokeProvider:()=>{authorized=false;},advance:()=>{now+=60001;}};
}
test('default off; persisted explicit grant can monitor without browser and stops after one-shot crossing',async()=>{
 const f=fixture();try{
 await f.monitor.poll();assert.equal(f.subscribed(),0);
 assert.ok(f.enable());assert.equal(new MonitorGrantStore(f.db).list(origin).length,1);
 await f.monitor.poll();assert.equal(f.subscribed(),1);
 f.tick(1,99);f.tick(2,100);assert.equal(f.alerts.events('owner',f.id).length,1);
 await f.monitor.poll();assert.equal(f.released(),1);
 }finally{f.monitor.close();f.db.close();}
});
test('grant checks owner and credential, revocation stops feed and clears baseline',async()=>{
 const f=fixture();try{
 assert.equal(f.grants.enable('other','projectx','one','device',origin),false);
 assert.equal(f.grants.enable('owner','projectx','one','device','https://wrong.example'),false);
 assert.ok(f.enable());await f.monitor.poll();f.tick(1,99);
 f.devices.revokeCredential('owner','device');f.tick(2,101);
 assert.equal(f.alerts.events('owner',f.id).length,0);
 await f.monitor.poll();assert.equal(f.released(),1);assert.deepEqual(f.grants.list(origin),[]);
 }finally{f.monitor.close();f.db.close();}
});
test('replacement revokes the grant rather than fighting the provider for its session',async()=>{
 const f=fixture();try{
 f.enable();await f.monitor.poll();f.replace();f.end();await f.monitor.poll();
 assert.equal(f.released(),1);assert.deepEqual(f.grants.list(origin),[]);
 f.advance();await f.monitor.poll();assert.equal(f.subscribed(),1);
 }finally{f.monitor.close();f.db.close();}
});
test('trusted origin change disables monitoring and invalidates outstanding events',async()=>{
 const f=fixture();try{
 f.enable();await f.monitor.poll();f.tick(1,99);f.changeOrigin();f.tick(2,101);await f.monitor.poll();
 assert.equal(f.released(),1);assert.equal(f.alerts.events('owner',f.id).length,0);
 }finally{f.monitor.close();f.db.close();}
});

test('failed crossing persistence marks the lease unavailable and retries without a stale baseline',async()=>{
 let fail=true;
 const f=fixture(()=>{if(fail)throw Error('fixture write failed');});
 try{
 f.enable();await f.monitor.poll();const grant=f.grants.list(origin)[0];
 f.tick(1,99);f.tick(2,100);
 assert.equal(f.alerts.events('owner',f.id).length,0);
 assert.notEqual(f.monitor.status(grant).monitorState,'listening');
 await f.monitor.poll();assert.equal(f.released(),1);
 assert.equal(f.monitor.status(grant).monitorState,'retry');
 fail=false;f.advance();await f.monitor.poll();assert.equal(f.subscribed(),2);
 f.tick(3,101);assert.equal(f.alerts.events('owner',f.id).length,0);
 f.tick(4,99);f.tick(5,100);assert.equal(f.alerts.events('owner',f.id).length,1);
 }finally{f.monitor.close();f.db.close();}
});
test('stale and future trade timestamps cannot cause a crossing or bridge a baseline',async()=>{
 const f=fixture();
 try{
 f.enable();await f.monitor.poll();
 f.tick(1,99);f.tick(2,101,-120000);f.tick(3,101);
 assert.equal(f.alerts.events('owner',f.id).length,0);
 f.tick(4,99);f.tick(5,101,40000);f.tick(6,101);
 assert.equal(f.alerts.events('owner',f.id).length,0);
 f.tick(7,99);f.tick(8,100);assert.equal(f.alerts.events('owner',f.id).length,1);
 }finally{f.monitor.close();f.db.close();}
});
test('close alerts: quiet candles close on time and uncertain candles are read once from the provider',async()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'); CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT); INSERT INTO broker_connections VALUES ('one','owner','projectx');");
 new DeviceAuthStore(db).registerVerified('owner',{id:'device',name:'phone',origin,rpId:'rr.example',publicKey:Uint8Array.from([1]),counter:0});
 const grants=new MonitorGrantStore(db),alerts=new LevelAlertStore(db),M=60000,T0=Date.parse('2026-12-28T15:00:00Z');
 const id=alerts.create('owner',{market,name:'Close',direction:'above',level:100,condition:'cross',onClose:true,timeframe:'5m'})!;
 let now=T0+2*M;const reads:number[][]=[],sent:string[]=[];
 const answers:({open:number;close:number}|null)[]=[null,{open:99,close:101}];
 const resolve:MonitorResolver=async(_g,desired)=>({version:'fixture',contracts:desired,authorized:()=>true,acquire:()=>({ready:Promise.resolve(true),release:()=>{}})});
 const monitor=new BackgroundAlertMonitor(grants,alerts,()=>origin,resolve,()=>now,60000,(_g,e)=>sent.push(e.id),async(_g,contractId,start,end)=>{reads.push([start,end]);assert.equal(contractId,'A');return answers.shift()??null;});
 const settle=()=>new Promise(r=>setImmediate(r));
 try{
  grants.enable('owner','projectx','one','device',origin);
  await monitor.poll();await settle();
  await monitor.poll(); // listening: the forming candle is now watched
  now=T0+5*M+3000;await monitor.poll();
  assert.equal(reads.length,0,'the provider gets a moment to finish the candle');
  now=T0+5*M+5000;await monitor.poll();await settle();
  assert.deepEqual(reads,[[T0,T0+5*M]]);
  assert.equal(sent.length,0,'no candle yet: one later retry');
  now=T0+5*M+20000;await monitor.poll();await settle();
  assert.equal(reads.length,2);
  assert.equal(sent.length,1);
  assert.equal(alerts.events('owner',id)[0].close_timeframe,'5m');
  now=T0+5*M+40000;await monitor.poll();await settle();
  assert.equal(reads.length,2,'nothing more to read');
 }finally{monitor.close();db.close();}
});
