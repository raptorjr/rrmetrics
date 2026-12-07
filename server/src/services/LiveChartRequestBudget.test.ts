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
