const {test}=require('node:test');
const assert=require('node:assert/strict');
const {projectLiveExecutionHistory,liveChartExecutions,mergeLiveExecutionHistory}=require('./liveChartExecutions');
const A='CON.F.US.MGC.G27',B='CON.F.US.MGC.J27';
const markets=[{key:A,displaySymbol:'MGCG7'},{key:B,displaySymbol:'MGCJ7'}];
const leg=(id,side,contractId=A,extra={})=>({id,accountId:7,contractId,creationTimestamp:new Date(Date.UTC(2026,11,9,12,0,id)).toISOString(),price:3800+id/10,profitAndLoss:side===0?null:2,side,size:1,voided:false,...extra});
const group=(id,entry,exit)=>({positionKey:id,accountId:7,contractId:entry.contractId,tradeIds:[entry.id,exit.id],enterTime:entry.creationTimestamp,exitTime:exit.creationTimestamp,direction:1,quantity:1});
test('Live chart uses exact selected account and contract, whole round trips in chronological order and independent open fills',()=>{
 const a=leg(1,0),b=leg(2,1),c=leg(3,0),d=leg(4,1),open=leg(5,0),other=leg(6,0,B);
 const history={accountId:7,trades:[other,open,d,c,b,a,leg(7,0,A,{voided:true}),leg(8,0,A,{accountId:8}),leg(9,0,A,{price:NaN})],grouped:{positions:[group('second',c,d),group('first',a,b)]}};
 const p=projectLiveExecutionHistory(history,7,markets);
 const recent=liveChartExecutions(p,{mode:'last'});
 assert.deepEqual(recent.MGCG7.map(t=>t.id),['second','provider-leg:7:5']);
 assert.deepEqual(recent.MGCG7[0].executions.map(e=>e.side),['buy','sell']);
 assert.equal(recent.MGCG7[0].executions[1].time,Date.parse(d.creationTimestamp));
 assert.equal(recent.MGCJ7.length,1);
 assert.equal(recent.MGCJ7[0].executions[0].price,other.price);
 assert.deepEqual(liveChartExecutions(p,{mode:'all'}).MGCG7.map(t=>t.id),['first','second','provider-leg:7:5']);
 assert.deepEqual(Object.keys(liveChartExecutions(p,{enabled:false})),[]);
 assert.deepEqual(projectLiveExecutionHistory(history,8,markets),{});
 assert.deepEqual(projectLiveExecutionHistory({...history,error:'unavailable'},7,markets),{});
});
test('unmatched closes are not paired, invalid or duplicate fills and cross-delivery groups cannot invent a trade',()=>{
 const a=leg(1,0),b=leg(2,1,B),c=leg(3,1),duplicate=leg(4,0),voided=leg(5,0,A,{voided:true});
 const p=projectLiveExecutionHistory({accountId:7,trades:[a,b,c,duplicate,duplicate,voided],grouped:{positions:[group('wrong',a,b),group('void',voided,c)]}},7,markets);
 const chart=liveChartExecutions(p,{mode:'all'});
 assert.equal(chart.MGCG7.length,2);
 assert.ok(chart.MGCG7.every(t=>t.executions.length===1));
 assert.equal(chart.MGCG7[1].executions[0].kind,'exit');
 assert.equal(chart.MGCJ7.length,1);
});
test('overlapping reconstructed groups do not duplicate execution markers',()=>{
 const a=leg(1,0),b=leg(2,1),c=leg(3,1);
 const p=projectLiveExecutionHistory({accountId:7,trades:[a,b,c],grouped:{positions:[group('one',a,b),group('two',a,c)]}},7,markets);
 const chart=liveChartExecutions(p,{mode:'all'});
 assert.equal(chart.MGCG7.length,3);
 assert.ok(chart.MGCG7.every(t=>t.executions.length===1));
});

test('Follow statistics uses exit trading date, preserves earlier entry, fixed counts ignore selected period',()=>{
 const at=(id,side,date)=>leg(id,side,A,{creationTimestamp:date});
 const a=at(1,0,'2026-11-15T12:00:00Z'),b=at(2,1,'2026-11-15T13:00:00Z');
 const c=at(3,0,'2026-12-01T12:00:00Z'),d=at(4,1,'2026-12-01T13:00:00Z');
 const e=at(5,0,'2026-12-08T22:59:00Z'),f=at(6,1,'2026-12-08T23:01:00Z');
 const p=projectLiveExecutionHistory({accountId:7,trades:[a,b,c,d,e,f],grouped:{positions:[group('older',a,b),group('month',c,d),group('today',e,f)]}},7,markets);
 const ids=(scope,mode='all',count=2)=>liveChartExecutions(p,{mode,count},scope,'2026-12-09').MGCG7.map(t=>t.id);
 assert.deepEqual(ids('today'),['today']);assert.deepEqual(ids('month'),['month','today']);assert.deepEqual(ids('account'),['older','month','today']);
 assert.deepEqual(ids('today','custom'),['month','today']);assert.deepEqual(ids('account','last'),['today']);
 assert.equal(liveChartExecutions(p,{mode:'all'},'today','2026-12-09').MGCG7[0].executions[0].time,Date.parse(e.creationTimestamp));
});
test('journal and recent provider history merge by exact identity, keep old fills and honor explicit corrections',()=>{
 const a=leg(1,0),b=leg(2,1),c=leg(3,0),d=leg(4,1);
 const stored={accountId:7,trades:[a,b,c,d],grouped:{positions:[group('old',a,b),group('same',c,d)]}};
 const recent={accountId:7,trades:[c,d,leg(5,0)],grouped:{positions:[group('same-live',c,d)]}};
 const merged=mergeLiveExecutionHistory(stored,recent,7);
 assert.equal(merged.trades.length,5);
 const p=projectLiveExecutionHistory(merged,7,markets);
 assert.deepEqual(liveChartExecutions(p,{mode:'all'}).MGCG7.map(t=>t.id),['old','same-live','provider-leg:7:5']);
 const corrected=projectLiveExecutionHistory(mergeLiveExecutionHistory(stored,{...recent,trades:[{...c,voided:true},d]},7),7,markets);
 assert.deepEqual(liveChartExecutions(corrected,{mode:'all'}).MGCG7.map(t=>t.id),['old','provider-leg:7:4']);
 assert.equal(mergeLiveExecutionHistory(stored,recent,8),null);
});
