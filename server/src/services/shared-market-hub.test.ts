import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SharedMarketHub,type MarketAdapter,type MarketNotice,type AdapterEvent,type MarketScope} from './shared-market-hub';
import {LevelAlertStore} from './level-alert-store';
import Database from 'better-sqlite3';
const scope:MarketScope={owner:'owner',provider:'fixture',identity:'canonical-provider-user',sourceId:'connection'};
function fake(provider='fixture',maxContracts=2){
 let opened=0,closed=0,authorized=true,emit:(e:AdapterEvent)=>void=()=>{};
 const sets:string[][]=[];
 const adapter:MarketAdapter={provider,maxContracts,authorized:()=>authorized,open:async(_scope,_signal,fn)=>{
  opened++;emit=fn;return {setContracts:async ids=>{sets.push([...ids]);},close:()=>{closed++;}};
 }};
 return {adapter,sets,send:(e:AdapterEvent)=>emit(e),opened:()=>opened,closed:()=>closed,revoke:()=>{authorized=false;}};
}
const data=(contractId:string,...prices:number[]):AdapterEvent=>({kind:'data',contractId,trades:prices.map((price,i)=>({price,ms:1000+i,volume:1}))});
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('same identity shares one connection; scanner stays active after browser releases',async()=>{
 const h=new SharedMarketHub(),f=fake(),chart:MarketNotice[]=[],scanner:MarketNotice[]=[];
 const a=h.subscribe(scope,f.adapter,['A'],()=>true,e=>chart.push(e))!;
 const b=h.subscribe(scope,f.adapter,['A'],()=>true,e=>scanner.push(e))!;
 assert.ok(await a.ready);assert.ok(await b.ready);assert.equal(f.opened(),1);assert.deepEqual(f.sets,[['A']]);
 f.send(data('A',99,100));assert.deepEqual(chart,scanner);
 const first=scanner[0];assert.equal(first.kind,'data');
 if(first.kind==='data')assert.deepEqual(first.trades.map(t=>t.sequence),[1,2]);
 a.release();await flush();f.send(data('A',101));
 assert.equal(chart.length,1);assert.equal(scanner.length,2);assert.equal(f.closed(),0);
 b.release();await flush();assert.equal(f.closed(),1);
});
test('union of requested contracts is bounded and market batches are scoped to each subscriber',async()=>{
 const h=new SharedMarketHub(),f=fake(),a:MarketNotice[]=[],b:MarketNotice[]=[];
 const x=h.subscribe(scope,f.adapter,['A'],()=>true,e=>a.push(e))!;assert.ok(await x.ready);
 const y=h.subscribe(scope,f.adapter,['B'],()=>true,e=>b.push(e))!;assert.ok(await y.ready);
 assert.equal(f.opened(),1);assert.deepEqual(f.sets,[['A'],['A','B']]);
 assert.equal(h.subscribe(scope,f.adapter,['C'],()=>true,()=>{}),null);
 f.send(data('B',100));f.send(data('C',200));assert.equal(a.filter(n=>n.kind==='data').length,0);assert.equal(b.filter(n=>n.kind==='data').length,1);
 assert.equal(a.length,0,'Adding B must not interrupt A');
 y.release();await flush();assert.deepEqual(f.sets.at(-1),['A']);x.release();await flush();
});
test('provider isolation, canonical identity conflict and revocation do not expose data',async()=>{
 const h=new SharedMarketHub(),f=fake(),g=fake('other'),a:MarketNotice[]=[],b:MarketNotice[]=[];
 let allowed=true;
 const x=h.subscribe(scope,f.adapter,['A'],()=>allowed,e=>a.push(e))!;assert.ok(await x.ready);
 assert.equal(h.subscribe({...scope,owner:'other'},f.adapter,['A'],()=>true,()=>{}),null);
 assert.equal(h.subscribe({...scope,sourceId:'different'},f.adapter,['A'],()=>true,()=>{}),null);
 const y=h.subscribe({...scope,provider:'other'},g.adapter,['A'],()=>true,e=>b.push(e))!;assert.ok(await y.ready);
 f.send(data('A',99));assert.equal(b.length,0);
 allowed=false;h.sweep();await flush();assert.equal(f.closed(),1);assert.equal(g.closed(),0);
 g.send(data('A',101));assert.equal(b.length,1);g.revoke();h.sweep();await flush();assert.equal(g.closed(),1);
 x.release();y.release();
});
test('scanner uses exact trade evidence, resets on gaps, and persists once with browser absent',async()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner')");
 const store=new LevelAlertStore(db),h=new SharedMarketHub(),f=fake();
 const market={provider:scope.provider,sourceId:scope.sourceId,contractId:'A'};
 const id=store.create(scope.owner,{market,name:'Level',direction:'above',level:100})!;
 const l=h.subscribe(scope,f.adapter,['A'],()=>true,n=>{
  if(n.kind==='data')store.recordTrades(scope.owner,n.market,n.trades);
  if(n.kind==='gap')store.breakContinuity(scope.owner,n.market);
  if(n.kind==='ended')store.breakContinuity(scope.owner);
 })!;
 try{
 assert.ok(await l.ready);
 f.send(data('A',99));f.send({kind:'gap',contractId:'A'});f.send(data('A',101));
 assert.equal(store.events(scope.owner,id).length,0);
 f.send({kind:'data',contractId:'A',trades:[],quote:{ms:1002,price:99}});
 f.send(data('A',101));assert.equal(store.events(scope.owner,id).length,0);
 f.send(data('A',99,100));assert.equal(store.events(scope.owner,id).length,1);
 f.send(data('A',99,101));assert.equal(store.events(scope.owner,id).length,1);
 }finally{l.release();await flush();db.close();}
});
test('release while opening reserves identity until stale connection is closed',async()=>{
 const h=new SharedMarketHub();let resolveOpen:()=>void=()=>{},closed=0;
 const adapter:MarketAdapter={provider:'fixture',maxContracts:2,authorized:()=>true,open:async()=>{
  await new Promise<void>(resolve=>{resolveOpen=resolve;});return {setContracts:async()=>{},close:()=>{closed++;}};
 }};
 const l=h.subscribe(scope,adapter,['A'],()=>true,()=>{})!;await flush();l.release();
 assert.equal(h.subscribe(scope,adapter,['A'],()=>true,()=>{}),null);
 resolveOpen();assert.equal(await l.ready,false);await flush();assert.equal(closed,1);
});
test('adapter failure terminates all consumers without reconnecting automatically',async()=>{
 const h=new SharedMarketHub(),events:MarketNotice[]=[];let closed=0;
 const adapter:MarketAdapter={provider:'fixture',maxContracts:2,authorized:()=>true,open:async()=>({setContracts:async()=>{throw Error('fixture');},close:()=>{closed++;}})};
 const l=h.subscribe(scope,adapter,['A'],()=>true,n=>events.push(n))!;
 assert.equal(await l.ready,false);assert.deepEqual(events,[{kind:'ended'}]);assert.equal(closed,1);await flush();
});

test('reattaching a scanner to a chart-owned stream explicitly breaks its old baseline',async()=>{
 const h=new SharedMarketHub(),f=fake(),events:MarketNotice[]=[];
 const chart=h.subscribe(scope,f.adapter,['A'],()=>true,()=>{})!;assert.ok(await chart.ready);
 const a=h.subscribe(scope,f.adapter,['A'],()=>true,n=>events.push(n))!;assert.ok(await a.ready);
 f.send(data('A',99));a.release();await flush();
 const b=h.subscribe(scope,f.adapter,['A'],()=>true,n=>events.push(n))!;assert.ok(await b.ready);
 f.send(data('A',101));
 assert.deepEqual(events.map(n=>n.kind),['gap','data','gap','data']);
 assert.equal(f.opened(),1);assert.deepEqual(f.sets,[['A']]);
 b.release();chart.release();await flush();
});

test('adding and removing a different browser market does not interrupt the existing chart or scanner',async()=>{
 const h=new SharedMarketHub(),events:MarketNotice[]=[];let emit:(e:AdapterEvent)=>void=()=>{},ack:()=>void=()=>{},sets=0;
 const adapter:MarketAdapter={provider:'fixture',maxContracts:2,authorized:()=>true,open:async(_s,_signal,fn)=>{emit=fn;return {setContracts:async()=>{if(++sets===2)await new Promise<void>(resolve=>{ack=resolve;});},close:()=>{}};}};
 const a=h.subscribe(scope,adapter,['A'],()=>true,n=>events.push(n))!;assert.ok(await a.ready);emit(data('A',99));
 const b=h.subscribe(scope,adapter,['B'],()=>true,()=>{})!;await flush();emit(data('A',100));emit(data('B',50));ack();assert.ok(await b.ready);
 b.release();await flush();emit(data('A',101));assert.deepEqual(events.map(n=>n.kind),['data','data','data']);
 assert.deepEqual(events.flatMap(n=>n.kind==='data'?n.trades.map(t=>t.sequence):[]),[1,2,3]);a.release();await flush();
});
test('a reader joining a running stream can read its newest live quote of the current epoch only',async()=>{
 const h=new SharedMarketHub(),f=fake();
 const viewer=h.subscribe(scope,f.adapter,['A'],()=>true,()=>{})!;assert.ok(await viewer.ready);
 const quote=(ms:number,price:number):AdapterEvent=>({kind:'data',contractId:'A',trades:[],quote:{ms,price}});
 f.send(quote(2000,100));f.send(quote(1500,99));
 const later=h.subscribe(scope,f.adapter,['A'],()=>true,()=>{})!;assert.ok(await later.ready);
 const seen=later.latest('A');
 assert.equal(seen?.quote.price,100,'an older quote must not replace a newer one');
 assert.equal(seen?.epoch,later.snapshot('A')?.epoch);
 assert.equal(later.latest('B'),null);
 f.send({kind:'gap',contractId:'A'});
 assert.equal(later.latest('A'),null,'a gap ends the epoch and its quote');
 f.send(quote(3000,101));
 assert.equal(later.latest('A')?.quote.price,101);
 later.release();assert.equal(later.latest('A'),null);
 viewer.release();await flush();
});
