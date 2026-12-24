import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateLevels,validLevels,type AccountValue,type Level} from './position-monitor-levels';
import {emptyState} from './position-monitor-rules';
const value=(pnl:number|null,more:Partial<AccountValue>={}):AccountValue=>({name:'XFA',day:'2026-12-28',pnl,balance:pnl,readAt:0,open:true,...more});
test('levels are any amount; each only once',()=>{
 const l={accountId:1,kind:'day-loss',amount:1800};
 assert.deepEqual(validLevels([l,{...l,kind:'balance-below',amount:-1800}])?.length,2);
 for(const bad of [null,[l,l],[{...l,amount:-1}],[{...l,amount:NaN}],[{...l,kind:'x'}],[{...l,extra:1}],[{...l,accountId:0}]])assert.equal(validLevels(bad),null);
});
test('every kind in both directions; a passing wrong value is not a message; a new day starts over',()=>{
 let state=emptyState(0),now=1000;
 const levels:Level[]=[{accountId:1,kind:'day-loss',amount:1800},{accountId:1,kind:'day-profit',amount:500},{accountId:1,kind:'balance-below',amount:-1900},{accountId:1,kind:'balance-above',amount:900}];
 const look=(v:AccountValue)=>{now+=1000;const r=evaluateLevels(state,levels,{1:v},now);state=JSON.parse(JSON.stringify(r.state));return [r.messages.map(m=>m.title),r.check] as const;};
 // The closing trade is there but the closed position still counts: twice the loss for one look.
 assert.deepEqual(look(value(-1900)),[[],true]);assert.deepEqual(look(value(-950,{readAt:now+1000})),[[],false]);
 look(value(-1800));look(value(-1800));assert.deepEqual(look(value(-1800,{readAt:now+1000})),[["Today's loss reached $1,800 · XFA"],false]);
 assert.deepEqual(look(value(-1801,{readAt:now})),[[],false]);
 look(value(-1950));look(value(-1950));assert.deepEqual(look(value(-1950,{readAt:now+1000}))[0],['Balance fell to -$1,900 · XFA']);
 look(value(1000));look(value(1000));assert.deepEqual(look(value(1000,{readAt:now+1000}))[0],["Today's profit reached $500 · XFA",'Balance rose to $900 · XFA']);
 const next={day:'2026-12-29'};look(value(-1800,next));look(value(-1800,next));assert.deepEqual(look(value(-1800,{...next,readAt:now+1000}))[0],["Today's loss reached $1,800 · XFA"]);
});
