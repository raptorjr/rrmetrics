const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createSelectedMarketArchiveScheduler}=require('./liveSelectedMarketArchive');
const mgc={key:'MGC.G27',displaySymbol:'MGC'},mnq={key:'MNQ.Z26',displaySymbol:'MNQ'};
function fixture(){
 const controller=new AbortController(),calls=[],updates=[],timers=new Map();let seq=0,items=[mgc],isReady=true,idle=true,request=async key=>({contractId:key,status:'backfill',backfillBefore:1,backfillDone:false,forwardUntil:2});
 const source=createSelectedMarketArchiveScheduler({request:async key=>{calls.push(key);return request(key);},signal:controller.signal,selected:()=>items,ready:()=>isReady,canRun:()=>idle,onUpdate:(symbol,data)=>updates.push([symbol,data]),schedule:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq;},cancel:id=>timers.delete(id)});
 return {source,controller,calls,updates,timers,items:x=>{items=x;},ready:x=>{isReady=x;},idle:x=>{idle=x;},request:x=>{request=x;}};
}
test('only displayed and ready selected contracts receive collection requests; rotation and disconnect are bounded',async()=>{
 const f=fixture();f.source.start();assert.equal(f.timers.size,1);
 f.idle(false);await f.source.step();assert.deepEqual(f.calls,[]);
 f.idle(true);f.ready(false);await f.source.step();assert.deepEqual(f.calls,[]);
 f.ready(true);await f.source.step();assert.deepEqual(f.calls,[mgc.key]);
 f.items([mnq]);await f.source.step();assert.deepEqual(f.calls,[mgc.key,mnq.key]);
 f.items([]);await f.source.step();assert.equal(f.calls.length,2);
 f.controller.abort();assert.equal(f.timers.size,0);await f.source.step();assert.equal(f.calls.length,2);
});
test('an in-flight step cannot overlap and an old selection cannot update the newly selected chart',async()=>{
 const f=fixture();let resolve;f.request(key=>new Promise(r=>resolve=()=>r({contractId:key,status:'idle',backfillBefore:1,backfillDone:true,forwardUntil:2})));
 const pending=f.source.step();await f.source.step();assert.deepEqual(f.calls,[mgc.key]);
 f.items([mnq]);resolve();await pending;assert.deepEqual(f.updates,[]);f.source.stop();
});
test('provider rejection stops further archival requests without altering chart state',async()=>{
 const f=fixture();f.request(async()=>{const error=Error('expired');error.status=401;throw error;});
 await f.source.step();assert.equal(f.timers.size,0);assert.deepEqual(f.updates,[['MGC',{status:'unavailable'}]]);
 await f.source.step();assert.equal(f.calls.length,1);
});
