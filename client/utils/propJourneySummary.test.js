const {test}=require('node:test');
const assert=require('node:assert/strict');
const {journeySummary}=require('./propJourneySummary');

test('journey summary: pass rate, trading days to pass and fail, XFA lifetime, fees by kind and deposits',()=>{
 const s=journeySummary({accounts:[
  {stage:'combine',status:'failed',tradingDays:4},{stage:'combine',status:'failed',tradingDays:2},{stage:'combine',status:'passed',tradingDays:7},
  {stage:'xfa',status:'failed',tradingDays:12,payouts:2,paidOut:1500},{stage:'combine',status:'active',tradingDays:1}],
  ledger:[{kind:'subscription',amount:-49},{kind:'reset',amount:-49},{kind:'reset',amount:-49},{kind:'activation',amount:-149},{kind:'payout',amount:1350},{kind:'deposit',amount:100},{kind:'subscription',amount:-49}]});
 assert.deepEqual(s,{combines:4,passed:1,failed:2,passRate:33,daysToPass:7,daysToFail:3,xfas:1,xfaClosed:1,xfaDays:12,back2Funded:0,payouts:2,paidOut:1500,
  fees:{subscription:98,reset:98,activation:149,reactivation:0},deposits:100});
 const empty=journeySummary({accounts:[{stage:'combine',status:'active',tradingDays:0}],ledger:[]});
 assert.equal(empty.passRate,null);assert.equal(empty.daysToPass,null);assert.equal(empty.xfas,0);
});
