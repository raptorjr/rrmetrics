import test from 'node:test';
import assert from 'node:assert/strict';
import {MarketQuietChecks,type FeedActivity,type MinuteTail} from './MarketQuietChecks';
const T=Date.parse('2026-12-09T16:00:00Z');
function setup(over:Partial<FeedActivity>={}){
 let at=T,reads=0,bar:MinuteTail|null={time:T/1000,close:100,volume:5},fail=false;
 const checks=new MarketQuietChecks(()=>at);
 const activity:FeedActivity={receivedAt:T,observedSinceMs:T-600000,lastTrade:{ms:T,price:100},lastPrice:100,lineOk:true,heardVolume:()=>5,...over};
 const state=()=>checks.state('m',activity,async()=>{reads++;if(fail)throw Error('offline');return bar;});
 const run=async(seconds:number)=>{let s=state();for(let i=0;i<seconds*4;i++){at+=250;s=state();await new Promise(r=>setImmediate(r));}return s;};
 return {checks,activity,run,state,set:(b:MinuteTail|null)=>{bar=b;},failing:(v:boolean)=>{fail=v;},reads:()=>reads,now:()=>at};
}
test('a slow market is confirmed before the price turns 15 s old, with few reads',async()=>{
 const s=setup();
 assert.equal(await s.run(9),'live');assert.equal(s.reads(),0);
 assert.equal(await s.run(3),'quiet');assert.equal(s.reads(),1);
 assert.equal(await s.run(60),'quiet');assert.equal(s.reads(),4);
});
test('trades the stream never delivered mean that prices have stopped, until one arrives',async()=>{
 const s=setup();await s.run(9);
 s.set({time:T/1000,close:101,volume:9});assert.equal(await s.run(3),'checking');
 s.set({time:T/1000,close:102,volume:12});assert.equal(await s.run(4),'checking');
 s.set({time:T/1000+60,close:103,volume:1});assert.equal(await s.run(4),'stopped');
 assert.equal(await s.run(40),'stopped');
 s.activity.receivedAt=s.now();assert.equal(s.state(),'live');
});
test('a difference in counting alone is not a fault',async()=>{
 const s=setup();s.set({time:T/1000,close:100,volume:7});
 assert.equal(await s.run(12),'checking');assert.equal(await s.run(4),'quiet');
});
test('one missed trade blocks only when it moved the price',async()=>{
 for(const [close,expected] of [[100,'quiet'],[101,'checking']] as const){
  const s=setup();await s.run(12);s.set({time:T/1000+60,close,volume:1});
  assert.equal(await s.run(45),expected);
 }
});
test('no answer, an old answer or a silent line never confirms',async()=>{
 const s=setup();s.failing(true);assert.equal(await s.run(40),'checking');
 const old=setup();await old.run(12);old.failing(true);assert.equal(await old.run(15),'quiet');assert.equal(await old.run(20),'checking');
 const line=setup({lineOk:false});assert.equal(await line.run(20),'checking');
});
test('a stream without a trade yet counts only candles after it started',async()=>{
 const s=setup({receivedAt:null,observedSinceMs:T,lastTrade:null});
 s.set({time:T/1000-60,close:100,volume:3});assert.equal(await s.run(12),'quiet');
 const m=setup({receivedAt:null,observedSinceMs:T,lastTrade:null});m.set({time:T/1000+60,close:100,volume:3});await m.run(12);
 m.set({time:T/1000+60,close:100,volume:4});assert.equal(await m.run(5),'stopped');
});
test('a connection is restarted at most once in five minutes',async()=>{
 const s=setup();assert.equal(s.checks.mayRestart('c'),true);assert.equal(s.checks.mayRestart('c'),false);assert.equal(s.checks.mayRestart('d'),true);
 await s.run(301);assert.equal(s.checks.mayRestart('c'),true);
});
