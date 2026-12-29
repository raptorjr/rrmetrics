import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {createECDH,randomBytes} from 'node:crypto';
import {DeviceAuthStore} from './device-auth-store';
import {MonitorGrantStore} from './level-alert-monitor';
import {LevelAlertStore} from './level-alert-store';
import {PushStore,levelPushPayload} from './web-push';
import {LevelAlertDelivery} from './level-alert-delivery';
const origin='https://rr.example',market={provider:'projectx',sourceId:'one',contractId:'A'};
const subscription=(id:string)=>{const e=createECDH('prime256v1');e.generateKeys();return {endpoint:'https://fcm.googleapis.com/fcm/send/'+id,keys:{p256dh:e.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};};
async function fixture(response:()=>Response=()=>new Response(null,{status:201})){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'),('other'); CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT); INSERT INTO broker_connections VALUES ('one','owner','projectx');");
 const auth=new DeviceAuthStore(db);auth.registerVerified('owner',{id:'phone',name:'Phone',origin,rpId:'rr.example',publicKey:Uint8Array.from([1]),counter:0});
 const grants=new MonitorGrantStore(db),alerts=new LevelAlertStore(db),push=new PushStore(db,'b'.repeat(64));
 grants.enable('owner','projectx','one','phone',origin);
 const grant=grants.list(origin)[0],device=await push.register('owner','phone',origin,'Phone',subscription('phone'),()=>true);
 let now=Date.now()+1000,calls=0;
 const allowed=(g:Pick<typeof grant,'owner'|'provider'|'source_id'|'origin'|'generation'>)=>grants.list(origin).some(a=>a.owner===g.owner&&a.provider===g.provider&&a.source_id===g.source_id&&a.origin===g.origin&&a.generation===g.generation);
 const transport:typeof fetch=async(_url,init)=>{calls++;assert.equal(init?.redirect,'error');assert.ok(init?.body);return response();};
 const createQueue=()=>new LevelAlertDelivery(db,push,()=>origin,allowed,()=>now,transport);
 const queue=createQueue();
 const fire=()=>{const id=alerts.create('owner',{market,name:'Gold high',direction:'above',level:100})!;
 const events=alerts.recordTrades('owner',market,[{market,epoch:'e',sequence:1,ms:now-1,price:99},{market,epoch:'e',sequence:2,ms:now,price:100}],now,event=>queue.enqueue(grant,event));
 assert.equal(events.length,1);return {id,event:events[0]};};
 return {db,auth,grants,alerts,push,grant,device:device!,queue,createQueue,fire,calls:()=>calls,advance:(ms:number)=>{now+=ms;}};
}
test('crossing snapshot delivers once across repeated polls and restart, never to a later registered device',async()=>{
 const f=await fixture();try{
 const {event}=f.fire();assert.equal(f.queue.list('owner',event.id)[0].status,'pending');assert.deepEqual(f.queue.list('other',event.id),[]);
 await f.push.register('owner','phone',origin,'Later',subscription('later'),()=>true);
 await f.queue.poll();assert.equal(f.calls(),1);assert.equal(f.queue.list('owner',event.id)[0].status,'accepted');
 const q=f.createQueue();q.recoverInterrupted();await q.poll();assert.equal(f.calls(),1);
 }finally{f.db.close();}
});
test('revoked grant blocks queued notification; stale pending event expires',async()=>{
 const f=await fixture();try{
 const {event}=f.fire();f.grants.disable('owner','projectx','one');await f.queue.poll();
 assert.equal(f.calls(),0);assert.equal(f.queue.list('owner',event.id)[0].status,'skipped');
 }finally{f.db.close();}
 const g=await fixture();try{
 const {event}=g.fire();g.advance(120001);await g.queue.poll();assert.equal(g.calls(),0);assert.equal(g.queue.list('owner',event.id)[0].status,'expired');
 }finally{g.db.close();}
});
test('provider rejection retries within the delivery window; accepted delivery never replays',async()=>{
 let count=0;const f=await fixture(()=>++count===1?new Response(null,{status:429,headers:{'Retry-After':'60'}}):new Response(null,{status:201}));
 try{const {event}=f.fire();await f.queue.poll();assert.equal(f.queue.list('owner',event.id)[0].status,'pending');
 await f.queue.poll();assert.equal(f.calls(),1);f.advance(61000);await f.queue.poll();assert.equal(f.calls(),2);
 assert.equal(f.queue.list('owner',event.id)[0].status,'accepted');await f.queue.poll();assert.equal(f.calls(),2);
 }finally{f.db.close();}
});
test('interrupted sending is terminal unknown; crossing and queue insertion are atomic',async()=>{
 const f=await fixture();try{
 const {event}=f.fire();f.db.prepare("UPDATE rr_level_alert_delivery SET status='sending' WHERE event_id=?").run(event.id);
 const q=f.createQueue();q.recoverInterrupted();await q.poll();assert.equal(f.calls(),0);assert.equal(q.list('owner',event.id)[0].status,'unknown');
 f.db.exec("CREATE TRIGGER reject_delivery BEFORE INSERT ON rr_level_alert_delivery BEGIN SELECT RAISE(ABORT,'fixture'); END;");
 assert.throws(()=>f.fire(),/fixture/);
 assert.equal(f.alerts.list('owner').filter(a=>a.status==='armed').length,1);
 }finally{f.db.close();}
});
test('alert payload uses bounded text and the trusted Live route',()=>{
 const payload=levelPushPayload(origin,{name:'Gold high',contract_id:'A',direction:'above',level:100,price:101});
 assert.equal(payload.notification.navigate,origin+'/trades?tab=live');assert.match(payload.notification.body,/Trade 101/);
});
test('close alert payload names the close, the timeframe and the closing price',()=>{
 const body=levelPushPayload(origin,{name:'Gold close',contract_id:'A',direction:'below',level:100,price:99.5,condition:'cross',close_timeframe:'15m'}).notification.body;
 assert.equal(body,'A · Closed below 100 on 15m · Close 99.5');
 assert.match(levelPushPayload(origin,{name:'Gold',contract_id:'A',direction:'above',level:100,price:101,close_timeframe:null}).notification.body,/Reached or crossed above 100 · Trade 101/);
});
