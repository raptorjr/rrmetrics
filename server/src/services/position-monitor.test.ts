import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {Hono} from 'hono';
import {createECDH,randomBytes} from 'node:crypto';
import {deviceStore,DEVICE_COOKIE,createDeviceGate} from '../middleware/device-auth';
import {createPositionMonitorRoutes} from '../routes/position-monitor';
import {PositionMonitor,monitorCloseAt,type AccountSource} from './position-monitor';
import {DEFAULT_OPTIONS} from './position-monitor-rules';
import type {Env,AuthContext} from '../bindings';
const site={origin:'https://rr.example',rpId:'rr.example'},owner='owner',secret='b'.repeat(64),C='CON.F.US.EP.H27';
async function fixture(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 for(const id of [owner,'other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.invalid','x');
 for(const [id,by] of [['one',owner],['theirs','other']]){db.prepare("INSERT INTO broker_connections(id,owner,broker,label) VALUES(?,?,'projectx','Topstep')").run(id,by);db.prepare('INSERT INTO projectx_connections(id,broker_connection_id) VALUES(?,?)').run('px-'+id,id);}
 db.prepare("INSERT OR REPLACE INTO live_provider_settings VALUES('one',1)").run();
 const session=deviceStore(db).registerVerifiedAndIssueSession(owner,{id:'phone',name:'Phone',publicKey:Uint8Array.of(1),counter:0,...site});
 const w={now:Date.now(),live:true,position:null as any,orders:[] as any[],reading:true,readAt:0,balance:50000,trades:[] as any[],price:null as number|null,priceReads:0,sent:0,status:201,checks:0,retained:null as null|(()=>boolean),released:0};
 const source:AccountSource={retain:(_s,_u,ok)=>{w.retained=ok;},release:()=>{w.released++;w.retained=null;},check:()=>{w.checks++;},
  observe:()=>{if(!w.reading)return null;w.readAt=w.now;return {accounts:[{id:7,name:'50K Combine',balance:w.balance,currencyCode:'USD'}],snapshots:[{accountId:7,positions:w.position?[w.position]:[],orders:w.orders,receivedAt:w.readAt,error:null}],histories:[{accountId:7,startAt:w.now-86400000,endAt:w.now,receivedAt:w.now,error:null,truncated:false,trades:w.trades}] as any};},price:async()=>{w.priceReads++;return w.price;}};
 const make=()=>new PositionMonitor(db,secret,source,()=>site.origin,()=>w.live,()=>w.now,async()=>{w.sent++;return new Response(null,{status:w.status});});
 let monitor=make();
 const ec=createECDH('prime256v1');ec.generateKeys();
 const register=()=>monitor.push.register(owner,'phone',site.origin,'Phone',{endpoint:'https://fcm.googleapis.com/fcm/send/fixture',keys:{p256dh:ec.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}},()=>true);
 const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
 app.use('*',async(c,next)=>{c.set('db',db as any);c.set('user',{id:owner,email:'x@example.invalid'});await next();});
 app.use('*',createDeviceGate(()=>site));app.route('/',createPositionMonitorRoutes(()=>site,()=>monitor));
 const post=async(action:string,body:unknown={},cookie=true,origin=site.origin)=>{const r=await app.request(site.origin+'/api/position-monitor/'+action,{method:'POST',headers:{Host:site.rpId,Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json',...(cookie?{Cookie:DEVICE_COOKIE+'='+session.token}:{})},body:JSON.stringify(body)});return {status:r.status,data:await r.json() as any};};
 const run=async(seconds:number)=>{for(let i=0;i<seconds;i++){w.now+=1000;await monitor.poll();}};
 const messages=()=>db.prepare('SELECT title,body FROM rr_position_messages ORDER BY rowid').all() as {title:string;body:string}[];
 return {db,w,post,run,register,messages,restart:()=>{monitor=make();},get monitor(){return monitor;}};
}
const stop=(id:number,size:number)=>({id,contractId:C,side:'Sell',size,type:4,status:1,stopPrice:6890});
const ORDERS={...DEFAULT_OPTIONS,orders:true};
test('off until the user turns it on from a signed-in device with notifications',async()=>{
 const f=await fixture(),save={sourceId:'one',accounts:null,options:ORDERS,levels:[] as unknown[]};
 assert.notEqual((await f.post('status',{},false)).status,200);assert.equal((await f.post('status',{},true,'https://evil.example')).status,403);
 const s=(await f.post('status')).data;assert.equal(s.sources.length,1);assert.equal(s.sources[0].enabled,false);assert.deepEqual(s.sources[0].options,{orders:false,exits:false,beforeClose:false,noStop:false,closeMinutes:15});
 f.w.position={contractId:C,side:'Long',size:2,averagePrice:6900};await f.run(5);assert.equal(f.w.retained,null);
 assert.equal((await f.post('save',save)).status,409);await f.register();
 for(const bad of [{...save,accounts:[]},{...save,accounts:[1.5]},{...save,options:{...ORDERS,closeMinutes:7}},{...save,options:{}},{...save,levels:[{accountId:7,kind:'day-loss',amount:-5}]},{...save,levels:'x'}])assert.equal((await f.post('save',bad)).status,400);
 assert.equal((await f.post('save',{...save,sourceId:'theirs'})).status,404);
 const on=await f.post('save',save);assert.equal(on.data.sources[0].enabled,true);await f.run(1);assert.equal(f.w.retained!(),true);
 const off=await f.post('disable',{sourceId:'one'});assert.equal(off.data.sources[0].enabled,false);assert.ok(f.w.released);f.db.close();
});
test('a leftover order on a Combine reaches the phone once, also across a restart, and nothing is sent to the provider',async()=>{
 const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:[7],options:ORDERS,levels:[] as unknown[]});
 f.w.position={contractId:C,side:'Long',size:3,averagePrice:6900};f.w.orders=[stop(1,3),stop(2,1)];await f.run(10);assert.equal(f.w.sent,0);
 f.restart();f.w.reading=false;await f.run(30);assert.deepEqual(f.messages(),[]);f.w.reading=true;
 f.w.position=null;f.w.orders=[stop(2,1)];await f.run(4);assert.equal(f.w.sent,0);assert.ok(f.w.checks);await f.run(4);
 assert.deepEqual(f.messages(),[{title:'Leftover order · 50K Combine',body:'ES is closed, but an order from that trade is still working: sell stop 1 at 6890. It can open a new trade. Check it in RR or TopstepX.'}]);
 assert.equal(f.w.sent,1);f.restart();await f.run(30);assert.equal(f.w.sent,1);
 assert.equal((await f.post('status')).data.messages[0].delivery,'accepted');f.db.close();
});
test('a failed message is tried again, but not once the problem is gone or the permission is withdrawn',async()=>{
 for(const after of ['retry','solved','off'] as const){
  const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:null,options:ORDERS,levels:[] as unknown[]});
  f.w.position={contractId:C,side:'Long',size:3,averagePrice:6900};f.w.orders=[stop(1,3),stop(2,1)];await f.run(3);
  f.w.status=503;f.w.position=null;f.w.orders=[stop(2,1)];await f.run(8);const failed=f.w.sent;assert.ok(failed>=1);
  f.w.status=201;if(after==='solved')f.w.orders=[];if(after==='off')f.w.live=false;await f.run(60);
  assert.equal(f.w.sent,after==='retry'?failed+1:failed,after);f.db.close();
 }
});
test('two problems at once do not wait for the pause between price alerts',async()=>{
 const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:null,options:ORDERS,levels:[] as unknown[]});
 const other={...stop(9,2),contractId:'CON.F.US.MGC.G27'};f.w.position={contractId:C,side:'Long',size:3,averagePrice:6900};f.w.orders=[stop(1,3)];await f.run(3);
 f.w.position={...f.w.position,contractId:other.contractId};f.w.orders=[stop(1,3),other];await f.run(3);f.w.position=null;await f.run(9);
 assert.equal(f.messages().length,2);assert.equal(f.w.sent,2);f.db.close();
});
test('removing the passkey ends the permission',async()=>{
 const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:null,options:ORDERS,levels:[] as unknown[]});assert.equal(f.monitor.grants().length,1);
 f.db.prepare("DELETE FROM device_auth_credentials WHERE id='phone'").run();assert.equal(f.monitor.grants().length,0);f.db.close();
});
test('the closing time follows each market; a short pause is not a close',()=>{
 const at=Date.parse;
 assert.equal(monitorCloseAt('ES',at('2026-12-08T20:00:00Z')),at('2026-12-08T21:10:00Z'));
 assert.equal(monitorCloseAt('ES',at('2026-12-08T21:30:00Z')),null);
 assert.equal(monitorCloseAt('ZC',at('2026-12-08T13:40:00Z')),null);
 assert.equal(monitorCloseAt('ZC',at('2026-12-08T19:10:00Z')),at('2026-12-08T19:20:00Z'));
 assert.equal(monitorCloseAt('ES',at('2026-12-24T17:50:00Z')),at('2026-12-24T18:00:00Z'));
});
test('own levels: today\'s loss with the open position, once a day, on any account',async()=>{
 const f=await fixture();await f.register();f.db.prepare("INSERT INTO projectx_market_contracts(broker_connection_id,contract_id,market_key,name,tick_size,tick_value,last_active,first_seen_ms,last_seen_ms,observation_source) VALUES('one',?,'CON.F.US.EP','ESH7',.25,12.5,1,1,1,'catalogue')").run(C);
 const levels=[{accountId:7,kind:'day-loss',amount:1800},{accountId:7,kind:'balance-below',amount:48000}];
 await f.post('save',{sourceId:'one',accounts:null,options:ORDERS,levels});await f.run(3);assert.equal(f.w.priceReads,0);
 // Lost 1,000 and 5 in costs today; long 2 from 6900, $50 a point.
 f.w.balance=48995;f.w.trades=[{id:1,accountId:7,contractId:C,creationTimestamp:new Date(f.w.now-1000).toISOString(),price:6900,profitAndLoss:-1000,fees:4,commissions:1,side:1,size:1,voided:false,orderId:1,fillId:1}];
 f.w.position={contractId:C,side:'Long',size:2,averagePrice:6900};f.w.orders=[stop(1,2)];f.w.price=6893;await f.run(20);
 const v=(await f.post('status')).data.sources[0].values[0];assert.equal(v.pnl,-1705);assert.equal(v.balance,48295);assert.deepEqual(f.messages(),[]);
 f.w.price=6892;await f.run(20);assert.deepEqual(f.messages(),[{title:"Today's loss reached $1,800 · 50K Combine",body:'Today: -$1,805, open positions included.'}]);
 f.w.price=6880;await f.run(25);assert.equal(f.messages().length,2);assert.equal(f.messages()[1].title,'Balance fell to $48,000 · 50K Combine');
 f.w.price=6900;await f.run(20);f.w.price=6880;await f.run(20);f.restart();await f.run(20);assert.equal(f.messages().length,2);assert.equal(f.w.sent,2);
 assert.ok(f.w.priceReads<=17,'about every ten seconds: '+f.w.priceReads);f.db.close();
});
test('own levels: a result that cannot be calculated is said, not guessed',async()=>{
 const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:null,options:ORDERS,levels:[{accountId:7,kind:'day-loss',amount:100}]});
 f.w.position={contractId:C,side:'Long',size:2,averagePrice:6900};f.w.price=6000;await f.run(170);assert.deepEqual(f.messages(),[]);await f.run(30);
 assert.deepEqual(f.messages().map(m=>m.title),['Cannot check your levels · 50K Combine']);assert.match(f.messages()[0].body,/No recent price for ES\./);await f.run(300);assert.equal(f.messages().length,1);f.db.close();
});
test('The server watches only while a message or an amount is chosen, and forgets the old view in between',async()=>{
 const f=await fixture(),save={sourceId:'one',accounts:[7],options:ORDERS,levels:[] as unknown[]};await f.register();
 assert.equal((await f.post('save',save)).data.sources[0].enabled,true);f.w.position={contractId:C,side:'Long',size:2,averagePrice:6900};await f.run(3);f.w.released=0;
 const off=(await f.post('save',{...save,options:DEFAULT_OPTIONS})).data.sources[0];assert.equal(off.enabled,false);assert.deepEqual(off.accounts,[7]);
 await f.run(1);assert.ok(f.w.released);f.w.retained=null;await f.run(300);assert.equal(f.w.retained,null);assert.equal(f.w.sent,0);
 await f.post('save',{...save,options:DEFAULT_OPTIONS,levels:[{accountId:7,kind:'day-loss',amount:1800}]});await f.run(1);assert.ok(f.w.retained);
 await f.post('save',save);await f.run(5);assert.deepEqual(f.messages(),[]);f.db.close();
});
test('the last message can be turned off without a device',async()=>{
 const f=await fixture(),save={sourceId:'one',accounts:null,options:DEFAULT_OPTIONS,levels:[] as unknown[]};
 assert.equal((await f.post('save',save)).status,200);assert.equal((await f.post('save',{...save,options:ORDERS})).status,409);f.db.close();
});
test('settings from before the choice keep the order problem messages',async()=>{
 const f=await fixture();await f.register();const {orders,...old}=ORDERS;
 const s=(await f.post('save',{sourceId:'one',accounts:null,options:old,levels:[]})).data.sources[0];assert.equal(s.options.orders,true);
 f.db.prepare("UPDATE rr_position_monitor SET options_json=?").run(JSON.stringify(old));assert.equal((await f.post('status')).data.sources[0].options.orders,true);f.db.close();
});

test('SL or TP hit is not sent to a device that shows the account, and only then',async()=>{
 const endpoint='https://fcm.googleapis.com/fcm/send/fixture',view='11111111-1111-4111-8111-111111111111';
 const hit=async(during:(f:Awaited<ReturnType<typeof fixture>>,second:number)=>Promise<unknown>,seconds=25)=>{
  const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:null,options:{...ORDERS,exits:true},levels:[]});
  f.w.position={contractId:C,side:'Long',size:2,averagePrice:6900};f.w.orders=[stop(1,2)];
  for(let i=0;i<5;i++){await during(f,i-5);await f.run(1);}
  f.w.position=null;f.w.orders=[];f.w.trades=[{id:1,accountId:7,contractId:C,creationTimestamp:new Date(f.w.now).toISOString(),price:6890,profitAndLoss:-1000,fees:4,commissions:1,side:1,size:2,voided:false,orderId:1,fillId:1}];
  let sentAt:number|null=null;
  for(let i=0;i<seconds;i++){await during(f,i);await f.run(1);if(f.w.sent&&sentAt===null)sentAt=i;}
  assert.equal(f.messages().length,1);assert.match(f.messages()[0].title,/^SL hit/);
  const delivery=(await f.post('status')).data.messages[0].delivery,sent=f.w.sent;f.db.close();return {sent,sentAt,delivery};
 };
 const watch=(f:Awaited<ReturnType<typeof fixture>>,more={})=>f.post('watching',{sourceId:'one',endpoint,view,accounts:[7],...more});
 const none=await hit(async()=>{});assert.equal(none.sent,1);
 const normal=none.sentAt!;
 // Watching all along.
 assert.deepEqual(await hit(async(f,s)=>{if(s%4===0)assert.deepEqual((await watch(f)).data,{needed:true});}),{sent:0,sentAt:null,delivery:'watched'});
 // Locked without a word just before the hit: later, but sent.
 const silent=await hit(async(f,s)=>{if(s===0)await watch(f);});assert.equal(silent.sent,1);assert.ok(silent.sentAt!>normal&&silent.sentAt!<=11,String(silent.sentAt));
 // Hidden and said so: no delay at all.
 assert.equal((await hit(async(f,s)=>{if(s===0)await watch(f);if(s===1)await watch(f,{accounts:[]});})).sentAt,normal);
 // Another account on screen, or another browser that is not this device.
 assert.equal((await hit(async f=>{await watch(f,{accounts:[8]});})).sentAt,normal);
 assert.equal((await hit(async f=>{assert.deepEqual((await watch(f,{endpoint:endpoint+'-pc'})).data,{needed:false});})).sentAt,normal);
 // One of two tabs is hidden; the other still shows it.
 assert.equal((await hit(async(f,s)=>{if(s%4===0)await watch(f);if(s===1)await watch(f,{view:view.replace(/1/g,'2'),accounts:[]});})).sent,0);
});
test('watching never holds back a real problem, and bad reports are refused',async()=>{
 const f=await fixture();await f.register();await f.post('save',{sourceId:'one',accounts:null,options:{...ORDERS,exits:true},levels:[]});
 const body={sourceId:'one',endpoint:'https://fcm.googleapis.com/fcm/send/fixture',view:'11111111-1111-4111-8111-111111111111',accounts:[7]};
 for(const bad of [{...body,view:'x'},{...body,accounts:'7'},{...body,accounts:[-1]},{...body,sourceId:''}])assert.equal((await f.post('watching',bad)).status,400);
 assert.notEqual((await f.post('watching',body,false)).status,200);assert.equal((await f.post('watching',body,true,'https://evil.example')).status,403);
 f.w.position={contractId:C,side:'Long',size:3,averagePrice:6900};f.w.orders=[stop(1,3),stop(2,1)];await f.run(3);
 f.w.position=null;f.w.orders=[stop(2,1)];for(let i=0;i<12;i++){await f.post('watching',body);await f.run(1);}
 assert.match(f.messages()[0].title,/^Leftover order/);assert.equal(f.w.sent,1);
 await f.post('save',{sourceId:'one',accounts:null,options:ORDERS,levels:[]});assert.deepEqual((await f.post('watching',body)).data,{needed:false});f.db.close();
});
