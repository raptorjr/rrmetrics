const {test}=require('node:test');
const assert=require('node:assert/strict');
const {liveTodayStatistics,liveAccountSummary}=require('./liveAccountStatistics');
const time=Date.parse('2026-12-07T16:00:00Z'),risk={net:-17.6,day:'2026-12-07'};
const leg=(id,profitAndLoss)=>({id,profitAndLoss,creationTimestamp:new Date(time).toISOString()});
const legs=[leg(1,100),leg(2,-80)];
const history={grouped:{incomplete:false},trades:legs};
const rows=[{exitTime:time/1000,pnl:95,fills:[{raw:legs[0]}]},{exitTime:time/1000,pnl:-90,fills:[{raw:legs[1]}]}];
test('current trading-day closed trade statistics use verified net round trips while realized P/L stays provider-based',()=>{
 const result=liveTodayStatistics(risk,history,rows);
 assert.equal(result.total,2);assert.equal(result.wins,1);assert.equal(result.losses,1);assert.equal(result.winRate,50);
 assert.equal(result.profitFactor,95/90);assert.equal(result.netPnl,5);assert.equal(result.realizedPnl,-17.6);
 assert.equal(liveTodayStatistics(risk,history,rows.slice(0,1)),null);
 assert.equal(liveTodayStatistics(risk,{...history,grouped:{incomplete:true}},rows),null);
 assert.equal(liveTodayStatistics({...risk,net:null},history,rows),null);
 assert.equal(liveTodayStatistics({...risk,net:0},{grouped:{incomplete:false},trades:[]},[]).total,0);
});
test('flat fresh account has zero unrealized and known equity; open or stale positions remain unknown',()=>{
 const account={balance:150000},view={complete:true,positions:[]};
 assert.deepEqual(liveAccountSummary(account,view,true,risk),{balance:150000,realized:-17.6,equity:150000,unrealized:0});
 assert.equal(liveAccountSummary(account,{...view,positions:[{}]},true,risk).equity,null);
 assert.equal(liveAccountSummary(account,view,false,risk).unrealized,null);
 assert.equal(liveAccountSummary(account,{complete:false,positions:[]},true,risk).unrealized,null);
});

test('live views prefer current day, fall back to imported data and never add overlapping history',()=>{
 const {liveStatisticsViews}=require('./liveAccountStatistics');
 const day='2026-12-07',stored={day,scopes:{today:{total:4,realizedPnl:40},month:{total:20,realizedPnl:200},account:{total:100,realizedPnl:1000}}};
 let v=liveStatisticsViews(day,{total:5,realizedPnl:50},55,stored);assert.deepEqual(v.today,{total:5,realizedPnl:55});assert.equal(v.todaySource,'live');assert.equal(v.month.total,20);assert.equal(v.account.total,100);
 v=liveStatisticsViews(day,null,55,stored);assert.equal(v.today.total,4);assert.equal(v.today.realizedPnl,55);assert.equal(v.todaySource,'mixed');
 v=liveStatisticsViews(day,null,null,stored);assert.equal(v.todaySource,'imported');assert.equal(v.today.realizedPnl,40);
 v=liveStatisticsViews('2027-01-01',null,null,stored);assert.equal(v.today,null);assert.equal(v.month,null);assert.equal(v.account.total,100);
 v=liveStatisticsViews(day,null,0,{status:'unimported',scopes:null});assert.deepEqual(v.today,{realizedPnl:0});assert.equal(v.month,null);assert.equal(v.account,null);
});
