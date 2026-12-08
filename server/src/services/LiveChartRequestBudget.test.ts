import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLiveChartRequestBudget} from './LiveChartRequestBudget';
test('allows five immediate requests, then releases capacity at the burst boundary',()=>{
 let at=0;const budget=createLiveChartRequestBudget(()=>at);
 for(let i=0;i<5;i++)assert.equal(budget.reserve().allowed,true);
 assert.deepEqual(budget.reserve(),{allowed:false,retryAfterMs:1000,providerBackoff:false});
 at=999;assert.equal(budget.reserve().retryAfterMs,1);
 at=1000;assert.equal(budget.reserve().allowed,true);
});
test('enforces forty starts in a rolling thirty seconds even across bursts',()=>{
 let at=0;const budget=createLiveChartRequestBudget(()=>at);
 for(let second=0;second<8;second++){at=second*1000;for(let i=0;i<5;i++)assert.equal(budget.reserve().allowed,true);}
 at=8000;assert.equal(budget.reserve().retryAfterMs,22000);
 at=29999;assert.equal(budget.reserve().retryAfterMs,1);
 at=30000;for(let i=0;i<5;i++)assert.equal(budget.reserve().allowed,true);
 assert.equal(budget.reserve().allowed,false);
});
test('provider backoff applies to every subsequent request and cannot be shortened',()=>{
 let at=0;const budget=createLiveChartRequestBudget(()=>at);
 assert.equal(budget.reserve().allowed,true);
 budget.backoff(90000);
 at=1000;budget.backoff(2000);
 assert.deepEqual(budget.reserve(),{allowed:false,retryAfterMs:89000,providerBackoff:true});
 at=90000;assert.equal(budget.reserve().allowed,true);
});

test('background uses the same window and leaves capacity for foreground reads',()=>{
 let at=0;
 const budget=createLiveChartRequestBudget(()=>at);
 for(let second=0;second<6;second++){
  at=second*1000;
  for(let i=0;i<4;i++)assert.equal(budget.reserve(true).allowed,true);
  assert.equal(budget.reserve(true).allowed,false);
  assert.equal(budget.reserve().allowed,true);
 }
 at=6000;
 assert.equal(budget.reserve(true).retryAfterMs,24000);
 assert.equal(budget.reserve().allowed,true);
 at=30000;
 assert.equal(budget.reserve(true).allowed,true);
});
test('foreground contention defers background only; provider backoff blocks both',()=>{
 let at=0;
 const budget=createLiveChartRequestBudget(()=>at);
 budget.deferBackground(5000);
 assert.equal(budget.reserve(true).retryAfterMs,5000);
 assert.equal(budget.reserve().allowed,true);
 at=5000;
 assert.equal(budget.reserve(true).allowed,true);
 budget.backoff(90000);
 assert.equal(budget.reserve(true).retryAfterMs,90000);
 assert.equal(budget.reserve().retryAfterMs,90000);
});
