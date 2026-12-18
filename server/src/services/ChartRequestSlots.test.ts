import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ChartRequestSlots} from './ChartRequestSlots';

test('two candle loads run together; a third waits for a slot instead of failing',async()=>{
 const slots=new ChartRequestSlots(2);
 assert.equal(await slots.acquire('c',false),true);
 assert.equal(await slots.acquire('c',false),true);
 let third=false;const waiting=slots.acquire('c',false,1000).then(v=>{third=v;});
 await new Promise(r=>setImmediate(r));
 assert.equal(third,false);
 slots.release('c',false);await waiting;
 assert.equal(third,true);
 slots.release('c',false);slots.release('c',false);
 assert.equal(slots.busy('c'),false);
});
test('exclusive work runs alone, and connections are independent',async()=>{
 const slots=new ChartRequestSlots(2);
 assert.equal(slots.tryAcquire('c',true),true);
 assert.equal(slots.tryAcquire('c',false),false);
 assert.equal(slots.tryAcquire('other',false),true);
 slots.release('c',true);
 assert.equal(slots.tryAcquire('c',false),true);
 assert.equal(slots.tryAcquire('c',true),false);
});
test('a waiting request times out or aborts with false and frees its place',async()=>{
 const slots=new ChartRequestSlots(1);
 assert.equal(slots.tryAcquire('c',false),true);
 assert.equal(await slots.acquire('c',false,20),false);
 const controller=new AbortController(),pending=slots.acquire('c',false,1000,controller.signal);
 controller.abort();assert.equal(await pending,false);
 slots.release('c',false);
 assert.equal(slots.busy('c'),false);
 assert.equal(slots.tryAcquire('c',false),true);
});
test('background archive steps never overtake waiting chart requests',async()=>{
 const slots=new ChartRequestSlots(1);
 slots.tryAcquire('c',false);
 const queued=slots.acquire('c',false,1000);
 slots.release('c',false);
 assert.equal(await queued,true);
 assert.equal(slots.tryAcquire('c',true),false);
 slots.release('c',false);
 assert.equal(slots.tryAcquire('c',true),true);
});
test('waiters are granted in arrival order',async()=>{
 const slots=new ChartRequestSlots(1),order:string[]=[];
 slots.tryAcquire('c',false);
 const a=slots.acquire('c',true,1000).then(()=>{order.push('catalogue');slots.release('c',true);});
 const b=slots.acquire('c',false,1000).then(()=>{order.push('bars');slots.release('c',false);});
 slots.release('c',false);await Promise.all([a,b]);
 assert.deepEqual(order,['catalogue','bars']);
});
