import {test} from 'node:test';
import assert from 'node:assert/strict';
import {armLevel,breakLevelContinuity,evaluateLevel,type AlertMarket,type LevelRule,type LevelTrade} from './level-alert-engine';
const market:AlertMarket={provider:'projectx',sourceId:'fixture',contractId:'delivery-A'};
const rule:LevelRule={market,direction:'above',level:100};
const trade=(sequence:number,price:number,patch:Partial<LevelTrade>={}):LevelTrade=>({market,epoch:'connection-1',sequence,ms:1000+sequence,price,...patch});
test('first trade establishes baseline; touch from below triggers exactly once; explicit rearm starts fresh',()=>{
 let r=evaluateLevel(rule,armLevel(),trade(1,101));assert.equal(r.crossed,false);
 r=evaluateLevel(rule,r.state,trade(2,99));assert.equal(r.crossed,false);
 r=evaluateLevel(rule,r.state,trade(3,100));assert.equal(r.crossed,true);
 r=evaluateLevel(rule,r.state,trade(4,99));assert.equal(r.crossed,false);
 r=evaluateLevel(rule,r.state,trade(5,101));assert.equal(r.crossed,false);
 assert.equal(r.state.triggered,true);
 assert.equal(breakLevelContinuity(r.state).triggered,true);
 assert.equal(evaluateLevel(rule,armLevel(),trade(6,101)).crossed,false);
});
test('below crossing supports negative prices and equal timestamp trades in sequence',()=>{
 const down:LevelRule={...rule,direction:'below',level:-10};
 const a=evaluateLevel(down,armLevel(),trade(1,-9,{ms:42}));
 assert.equal(evaluateLevel(down,a.state,trade(2,-10,{ms:42})).crossed,true);
});
test('other provider, source and delivery never mutate the selected baseline',()=>{
 const a=evaluateLevel(rule,armLevel(),trade(1,99));
 for(const other of [{...market,provider:'other'},{...market,sourceId:'other'},{...market,contractId:'delivery-B'}]){
  const r=evaluateLevel(rule,a.state,trade(2,110,{market:other}));assert.equal(r.crossed,false);assert.equal(r.state,a.state);
 }
 assert.equal(evaluateLevel(rule,a.state,trade(2,101)).crossed,true);
});
test('duplicate and older sequence numbers do not rewind the baseline',()=>{
 const a=evaluateLevel(rule,armLevel(),trade(5,99));
 for(const seq of [5,4])assert.equal(evaluateLevel(rule,a.state,trade(seq,110)).state,a.state);
 assert.equal(evaluateLevel(rule,a.state,trade(6,101)).crossed,true);
});
test('gaps, reconnects, invalid observations and backwards timestamps never infer a crossing',()=>{
 const a=evaluateLevel(rule,armLevel(),trade(1,99));
 for(const bad of [trade(3,101),trade(2,101,{epoch:'connection-2'}),trade(2,101,{ms:1})]){
  const r=evaluateLevel(rule,a.state,bad);assert.equal(r.crossed,false);assert.equal(r.state.triggered,false);
 }
 for(const bad of [trade(2,NaN),trade(2,101,{epoch:''}),trade(2,101,{sequence:1.5})]){
  const r=evaluateLevel(rule,a.state,bad);assert.equal(r.state.last,null);
  assert.equal(evaluateLevel(rule,r.state,trade(3,101)).crossed,false);
 }
 assert.equal(evaluateLevel(rule,breakLevelContinuity(a.state),trade(2,101)).crossed,false);
 const gap=evaluateLevel(rule,a.state,trade(3,101));
 const back=evaluateLevel(rule,gap.state,trade(4,99));
 assert.equal(evaluateLevel(rule,back.state,trade(5,101)).crossed,true);
});
test('touching an already reached level does not count as another crossing',()=>{
 const a=evaluateLevel(rule,armLevel(),trade(1,100));
 assert.equal(evaluateLevel(rule,a.state,trade(2,100)).crossed,false);
 assert.equal(evaluateLevel(rule,a.state,trade(2,101)).crossed,false);
});

test('touch fires from either side, at exact first trade, and never infers a gap crossing',()=>{
 const touch:LevelRule={...rule,condition:'touch'};
 for(const [before,after] of [[99,100],[101,100],[99,101],[101,99]]){
  const first=evaluateLevel(touch,armLevel(),trade(1,before));assert.equal(first.crossed,false);
  const next=evaluateLevel(touch,first.state,trade(2,after));assert.equal(next.crossed,true);
  assert.equal(evaluateLevel(touch,next.state,trade(3,100)).crossed,false);
 }
 assert.equal(evaluateLevel(touch,armLevel(),trade(1,100)).crossed,true);
 const first=evaluateLevel(touch,armLevel(),trade(1,99));
 assert.equal(evaluateLevel(touch,first.state,trade(3,101)).crossed,false);
});
