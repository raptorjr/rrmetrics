import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ChartViewLeases,validChartView} from './chart-view-leases';
import {SharedMarketHub,type AdapterEvent,type MarketScope,type MarketAdapter,type MarketNotice} from './shared-market-hub';
import {createProjectXNoticeBuffer} from './ProjectXSharedMarketAdapter';
const scope={owner:'owner',sourceId:'source'},market:MarketScope={...scope,provider:'fixture',identity:'identity'};
const phone='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',desktop='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(graceMs=240000){
 let now=61000,opened=0,closed=0,emit:(e:AdapterEvent)=>void=()=>{};
 const sets:string[][]=[],hub=new SharedMarketHub(()=>now),views=new ChartViewLeases(()=>now,graceMs);
 const adapter:MarketAdapter={provider:'fixture',maxContracts:12,authorized:()=>true,async open(_scope,_signal,fn){
  opened++;emit=fn;return {setContracts:async ids=>{sets.push([...ids]);},close:()=>{closed++;}};
 }};
 const attach=(id:string,revision:number,ids:string[],access=()=>true,retain=()=>true,notice:(n:MarketNotice)=>void=()=>{})=>views.attach(scope,{id,revision},access,retain,(allowed,notice)=>{
  const lease=hub.subscribe(market,adapter,ids,allowed,notice);
  return lease?{...lease,end:()=>null}:null;
 },notice,()=>{},ids);
 const send=(ms:number,contractId:string,price:number)=>{now=ms;emit({kind:'data',contractId,trades:[{ms,price,volume:1}]});};
 return {hub,views,attach,send,sets,opened:()=>opened,closed:()=>closed,advance:(ms:number)=>{now+=ms;}};
}
test('automatically retains only actual view markets, shares desktop and phone, and replaces obsolete view demand',async()=>{
 const f=fixture();
 try{
  const a=f.attach(phone,1,['MGC'])!;assert.ok(await a.lease.ready);
  assert.deepEqual(f.sets,[['MGC']]);
  const b=f.attach(desktop,1,['MGC','MES','MNQ'])!;assert.ok(await b.lease.ready);
  assert.deepEqual(f.sets.at(-1),['MES','MGC','MNQ']);
  assert.equal(f.opened(),1);
  a.detach();b.detach();await flush();
  f.send(125000,'MGC',100);f.send(185000,'MGC',101);
  const resumed=f.attach(phone,2,['MGC'])!;assert.ok(await resumed.lease.ready);
  assert.deepEqual(resumed.lease.snapshot('MGC')?.bars.map(b=>b.close),[100,101]);
  assert.equal(f.opened(),1);
  const changed=f.attach(desktop,2,['MGC'])!;assert.ok(await changed.lease.ready);await flush();
  assert.deepEqual(f.sets.at(-1),['MGC']);
  assert.equal(changed.lease.snapshot('MNQ'),null);
  b.close();a.close(); // late cleanup cannot release the new view
  assert.equal(f.attach(phone,1,['MNQ']),null);
  f.views.release(scope,{id:phone,revision:3});await flush();
  assert.equal(f.closed(),0);assert.equal(f.attach(phone,2,['MGC']),null);
  changed.detach();f.advance(240001);f.views.sweep();await flush();
  assert.equal(f.closed(),1);assert.equal(f.opened(),1);
 }finally{f.hub.close();await flush();}
});
test('revocation, explicit stop and non-revocable legacy session release the retained lease',async()=>{
 for(const mode of ['revoked','stop','legacy']){
  const f=fixture();let allowed=true;
  try{
   const a=f.attach(phone,1,['MGC'],()=>allowed,()=>mode!=='legacy')!;assert.ok(await a.lease.ready);
   a.detach();
   if(mode==='revoked'){allowed=false;f.views.sweep();}
   if(mode==='stop')f.views.release(scope,{id:phone,revision:2});
   await flush();assert.equal(f.closed(),1);assert.equal(f.opened(),1);
  }finally{f.hub.close();await flush();}
 }
 assert.equal(validChartView({id:phone,revision:1}),true);
 assert.equal(validChartView({id:'market',revision:1}),false);
 assert.equal(validChartView({id:phone,revision:0}),false);
});
test('provider termination never opens a replacement while all views are detached',async()=>{
 const f=fixture();try{
  const a=f.attach(phone,1,['MGC'])!;assert.ok(await a.lease.ready);a.detach();
  f.hub.close();await flush();f.views.sweep();
  assert.equal(f.opened(),1);assert.equal(f.closed(),1);
 }finally{f.hub.close();await flush();}
});

test('overflow in a suspended browser relay does not discard the healthy source cache',async()=>{
 const f=fixture();try{
  const buffer=createProjectXNoticeBuffer(1,true);
  const a=f.attach(phone,1,['MGC'],()=>true,()=>true,buffer.notice)!;
  assert.ok(await a.lease.ready);
  f.send(125000,'MGC',100);f.send(125001,'MGC',101);
  assert.equal(buffer.failed(),true);
  // A terminal relay frame releases its reader, not the source demand.
  a.detach();buffer.drain();await flush();
  f.send(185000,'MGC',102);
  const b=f.attach(phone,2,['MGC'])!;assert.ok(await b.lease.ready);
  assert.equal(f.opened(),1);assert.equal(f.closed(),0);
  assert.deepEqual(b.lease.snapshot('MGC')?.bars.map(bar=>[bar.close,bar.volume]),[[101,2],[102,1]]);
  b.close();await flush();assert.equal(f.closed(),1);
 }finally{f.hub.close();await flush();}
});


test('default detached lease covers overnight while still honoring credential revocation',async()=>{
 const {CHART_RESUME_GRACE_MS}=await import('./chart-view-leases');
 assert.equal(CHART_RESUME_GRACE_MS,24*60*60000);
 const f=fixture(CHART_RESUME_GRACE_MS);let authorized=true;
 try{
  const a=f.attach(phone,1,['MGC'],()=>authorized)!;assert.ok(await a.lease.ready);a.detach();
  f.advance(8*3600000);f.views.sweep();await flush();assert.equal(f.closed(),0);
  const b=f.attach(phone,2,['MGC'],()=>authorized)!;assert.ok(await b.lease.ready);assert.equal(f.opened(),1);b.detach();
  authorized=false;f.views.sweep();await flush();assert.equal(f.closed(),1);
 }finally{f.hub.close();await flush();}
});


test('maintenance sees only deduplicated authorized chart contracts, including overnight detached demand',async()=>{
 const f=fixture(24*60*60000);let allowed=true;
 try{
  const a=f.attach(phone,1,['MGC'],()=>allowed)!;assert.ok(await a.lease.ready);
  const b=f.attach(desktop,1,['MGC','MNQ'])!;assert.ok(await b.lease.ready);
  a.detach();b.detach();assert.deepEqual(f.views.activeCharts().map(c=>c.contractId).sort(),['MGC','MNQ']);
  f.views.release(scope,{id:desktop,revision:2});await flush();
  const charts=f.views.activeCharts();assert.deepEqual(charts.map(c=>c.contractId),['MGC']);
  allowed=false;assert.equal(charts[0].authorized(),false);assert.equal(charts[0].snapshot(),null);assert.deepEqual(f.views.activeCharts(),[]);
 }finally{f.hub.close();await flush();}
});
