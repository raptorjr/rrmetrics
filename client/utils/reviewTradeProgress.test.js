const {test}=require('node:test');const assert=require('node:assert/strict');
const {reviewTradeProgress}=require('./reviewTradeProgress');
const trade={instrument:'MNQ',direction:'long',exitTime:180};
const fills=[{kind:'entry',direction:'long',time:0,price:100,quantity:2},{kind:'entry',direction:'long',time:120,price:104,quantity:2},{kind:'exit',direction:'short',time:180,price:103,quantity:4}];
const bar=(time,high,low,close)=>({time:time*1000,high,low,close});
const bars=[bar(0,999,1,101),bar(60,105,98,104),bar(120,999,1,103),bar(180,999,1,103)];
test('review progress includes only revealed fills, excludes ambiguous fill-bar extremes and uses weighted inventory',()=>{
 const current=reviewTradeProgress(trade,{fills:fills.slice(0,1)},{bars:bars.slice(0,2),truncated:false},60);
 assert.deepEqual([current.quantity,current.total,current.best,current.worst,current.points],[2,16,20,-8,8]);
 const added=reviewTradeProgress(trade,{fills:fills.slice(0,2)},{bars:bars.slice(0,3),truncated:false},60);
 assert.equal(added.averagePrice,102);assert.equal(added.total,8);assert.equal(added.best,20);
 const closed=reviewTradeProgress(trade,{fills},{bars,truncated:false},60);
 assert.equal(closed.quantity,0);assert.equal(closed.realized,8);assert.equal(closed.total,8);assert.equal(closed.drawdown,8);assert.equal(closed.complete,true);
 assert.equal(reviewTradeProgress(trade,{fills},{bars:bars.slice(2),truncated:true},60).complete,false);
 assert.equal(reviewTradeProgress({...trade,instrument:'unknown'},{fills},{bars},60),null);
});
test('short partial reduction keeps realized and unrealized separate',()=>{
 const t={instrument:'MGC',direction:'short',exitTime:180};
 const f=[{kind:'entry',direction:'short',time:0,price:100,quantity:2},{kind:'exit',direction:'long',time:60,price:98,quantity:1}];
 const p=reviewTradeProgress(t,{fills:f},{bars:[bar(0,101,99,100),bar(60,100,97,97)]},60);
 assert.equal(p.quantity,1);assert.equal(p.realized,20);assert.equal(p.unrealized,30);assert.equal(p.total,50);
});

test('legacy finer source does not invent intrabar exposure within an execution candle',()=>{
 const t={instrument:'MNQ',direction:'long',exitTime:180};
 const f=[{kind:'entry',direction:'long',time:0,price:100,quantity:1}];
 const p=reviewTradeProgress(t,{fills:f,interval:60},{bars:[bar(0,999,1,120),bar(30,999,1,101),bar(60,105,98,104),bar(90,104,99,104)],truncated:false},30);
 assert.equal(p.best,10);assert.equal(p.worst,-4);assert.equal(p.total,8);assert.equal(p.drawdown,0);
});

const {selectReviewProgress,retainReviewProgress}=require('./reviewTradeProgress');
test('progress keeps its last verified values and fills during a forward request, then swaps atomically',()=>{
 const session={},source={},t=trade;
 const target=(time,count,extra={})=>({session,trade:t,source,stageKey:'management',decisionKey:'management|'+(time+60)+'|'+count,reveal:{selectedTime:time,through:time+60,fills:fills.slice(0,count)},...extra});
 const first={...target(60,1),result:{bars:bars.slice(0,2),through:120}};
 const next=target(120,2,{result:null});
 assert.equal(selectReviewProgress(first,next),first);
 assert.equal(retainReviewProgress(first,next),first);
 const last={...next,result:{bars:bars.slice(0,3),through:180}};
 assert.equal(retainReviewProgress(first,last),last);
 assert.equal(selectReviewProgress(last,first),null);
 assert.equal(retainReviewProgress(last,{...first,result:null}),null);
 assert.equal(retainReviewProgress(last,{...first,result:first.result}),first);
 assert.equal(retainReviewProgress(first,{...next,error:'read failed'}),null);
 assert.equal(retainReviewProgress(first,{...next,source:{}}),null);
 assert.equal(retainReviewProgress(first,{...next,source:null}),null);
 assert.equal(retainReviewProgress(first,{...next,session:{}}),null);
 assert.equal(retainReviewProgress(first,{...next,trade:{...t}}),null);
 assert.equal(retainReviewProgress(first,{...next,stageKey:'exit-2'}),null);
 assert.equal(retainReviewProgress(first,{...next,reveal:{...next.reveal,fills:[{...fills[0]},fills[1]]}}),null);
});
