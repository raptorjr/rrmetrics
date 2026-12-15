import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ObservedMinuteCache} from './observed-minute-cache';
import {SharedMarketHub,type MarketScope,type AdapterEvent,type MarketAdapter} from './shared-market-hub';

test('observed cache aggregates by event time, preserves equal-time arrival order, and never invents quiet bars',()=>{
 const c=new ObservedMinuteCache('epoch',61000);
 const tick=(sequence:number,ms:number,price:number,volume=1)=>({epoch:'epoch',sequence,ms,price,volume});
 c.add([tick(1,62000,100),tick(2,125000,105,2),tick(3,122000,99,3),tick(4,125000,103,4),tick(5,245000,110)],250000);
 c.add([tick(4,125000,103,4)],250000);
 const snapshot=c.snapshot(250000);
 assert.equal(snapshot.invalid,false);
 assert.equal(snapshot.sequence,5);
 assert.equal(snapshot.candidateFromMs,120000);
 assert.deepEqual(snapshot.bars,[
  {time:60,open:100,high:100,low:100,close:100,volume:1},
  {time:120,open:99,high:105,low:99,close:103,volume:9},
  {time:240,open:110,high:110,low:110,close:110,volume:1}
 ]);
 snapshot.bars[1].close=0;
 assert.equal(c.snapshot(250000).bars[1].close,103);
});
test('retention advances without events; sequence gaps and future ticks invalidate evidence',()=>{
 const c=new ObservedMinuteCache('epoch',0);
 c.add([{epoch:'epoch',sequence:1,ms:1,price:10,volume:1}],10);
 assert.equal(c.snapshot(120*60000).bars.length,1);
 assert.equal(c.snapshot(120*60000,120).bars.length,0);
 assert.equal(c.snapshot(1440*60000).bars.length,0);
 c.add([{epoch:'epoch',sequence:3,ms:1440*60000,price:12,volume:1}],1440*60000);
 assert.equal(c.snapshot(1440*60000).invalid,true);
 const future=new ObservedMinuteCache('epoch',0);
 future.add([{epoch:'epoch',sequence:1,ms:100,price:10,volume:1}],10);
 assert.equal(future.snapshot(10).invalid,true);
 assert.equal(future.snapshot(10).bars.length,0);
});
test('one hub retains chart evidence while a reader is absent, isolates leases, resets on gap and revocation',async()=>{
 const scope:MarketScope={owner:'owner',provider:'fixture',identity:'identity',sourceId:'source'};
 let now=61000,allowed=true,opened=0,emit:(event:AdapterEvent)=>void=()=>{};
 const hub=new SharedMarketHub(()=>now);
 const adapter:MarketAdapter={provider:'fixture',maxContracts:2,authorized:()=>allowed,async open(_scope,_signal,fn){
  opened++;emit=fn;return {setContracts:async()=>{},close:()=>{}};
 }};
 const anchor=hub.subscribe(scope,adapter,['A'],()=>true,()=>{})!;assert.ok(await anchor.ready);
 const phone=hub.subscribe(scope,adapter,['A'],()=>true,()=>{})!;assert.ok(await phone.ready);
 const send=(ms:number,price:number)=>{now=ms;emit({kind:'data',contractId:'A',trades:[{ms,price,volume:1}]});};
 send(125000,100);phone.release();send(185000,101);send(245000,102);
 assert.equal(phone.snapshot('A'),null);
 const resumed=hub.subscribe(scope,adapter,['A'],()=>true,()=>{})!;assert.ok(await resumed.ready);
 assert.equal(opened,1);
 assert.deepEqual(resumed.snapshot('A'),anchor.snapshot('A'));
 assert.deepEqual(resumed.snapshot('A')?.bars.map(b=>b.close),[100,101,102]);
 assert.equal(resumed.snapshot('B'),null);
 const epoch=resumed.snapshot('A')?.epoch;
 emit({kind:'gap',contractId:'A'});assert.equal(resumed.snapshot('A'),null);
 send(305000,103);assert.notEqual(resumed.snapshot('A')?.epoch,epoch);
 assert.deepEqual(resumed.snapshot('A')?.bars.map(b=>b.close),[103]);
 allowed=false;assert.equal(resumed.snapshot('A'),null);
 hub.close();
});


test('one full day of observed minutes with a legacy two-hour view and bounded incremental patches',()=>{
 const c=new ObservedMinuteCache('epoch',0),day=1440*60000;
 for(let i=0;i<1440;i++)c.add([{epoch:'epoch',sequence:i+1,ms:i*60000+1,price:100+i,volume:1}],i*60000+1);
 assert.equal(c.snapshot(day-1).bars.length,1440);
 const legacy=c.snapshot(day-1,120);assert.equal(legacy.bars.length,120);assert.equal(legacy.retainedFromMs,1320*60000);
 const patch=c.snapshot(day-1,1440,new Set([0,1439*60000]));assert.deepEqual(patch.bars.map(b=>b.time),[0,1439*60]);
 assert.equal(c.snapshot(day).bars.length,1439);
});
