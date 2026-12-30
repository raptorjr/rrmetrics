import test from 'node:test';
import assert from 'node:assert/strict';
import {ChartCatalogues,CATALOGUE_KEEP_MS} from './ChartCatalogues';
import type {ChartContract} from './ProjectXChartMirror';
const contracts:ChartContract[]=[{id:'CON.F.US.MGC.G27',name:'MGCG7',description:'Micro Gold',tickSize:0.1,tickValue:1,activeContract:true,symbolId:'F.US.MGC'}];

test('a list dropped after a quiet period is read again, once for simultaneous requests',async()=>{
 let at=1_000_000,reads=0;const store=new ChartCatalogues(()=>at),read=async()=>{reads++;return contracts;};
 store.set('a',contracts);
 at+=CATALOGUE_KEEP_MS;store.prune(()=>false);assert.ok(store.get('a'));
 at+=1;store.prune(()=>true);assert.ok(store.get('a'));
 store.prune(()=>false);assert.equal(store.get('a'),undefined);
 const [x,y]=await Promise.all([store.ensure('a','v1',read),store.ensure('a','v1',read)]);
 assert.equal(reads,1);assert.equal(x,y);assert.deepEqual(x,{at,contracts});
 await store.ensure('a','v1',read);assert.equal(reads,1);
});
test('a failed read reaches every waiter and the next request tries again',async()=>{
 const store=new ChartCatalogues();let reads=0;
 const failing=async()=>{reads++;throw Error('offline');};
 const results=await Promise.allSettled([store.ensure('a','v1',failing),store.ensure('a','v1',failing)]);
 assert.deepEqual(results.map(r=>r.status),['rejected','rejected']);assert.equal(reads,1);assert.equal(store.get('a'),undefined);
 assert.equal((await store.ensure('a','v1',async()=>contracts)).contracts,contracts);
});
test('connections and renewed sessions never share a read',async()=>{
 const store=new ChartCatalogues();let reads=0;const read=async()=>{reads++;return contracts;};
 await Promise.all([store.ensure('a','v1',read),store.ensure('a','v2',read),store.ensure('b','v1',read)]);
 assert.equal(reads,3);
});
