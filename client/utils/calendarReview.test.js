const test=require('node:test');
const assert=require('node:assert/strict');
const {calendarReviewIdentity,calendarReviewGroups,calendarReviewSelection}=require('./calendarReview');
const projection=(session,id,domain='practice')=>({_id:'replay::'+session+'::'+id,domain,replaySessionId:session,replayTradeId:id});
test('calendar reviews use stable session-scoped identities rather than projected prices or dates',()=>{
 const first=projection('s1','trade-1'),other=projection('s2','trade-1','backtesting'),second=projection('s1','trade-2');
 assert.deepEqual(calendarReviewIdentity(first),{sessionId:'s1',tradeId:'trade-1'});
 assert.equal(calendarReviewIdentity({...first,domain:'real'}),null);
 assert.equal(calendarReviewIdentity({...first,replayTradeId:'trade-2'}),null);
 assert.deepEqual(calendarReviewIdentity({...first,replayTradeId:undefined}),{sessionId:'s1',tradeId:'trade-1'});
 assert.deepEqual(calendarReviewGroups([first,other,second,first]),[{sessionId:'s1',tradeIds:['trade-1','trade-2']},{sessionId:'s2',tradeIds:['trade-1']}]);
 const a={id:'trade-1',fills:[{price:10}]},b={id:'trade-2',fills:[{price:20}]};
 const session={id:'s1',trades:[a,b,{id:'different-day'}]};
 assert.deepEqual(calendarReviewSelection(first,[second,other,first],session),{trade:a,queue:[b,a]});
 assert.equal(calendarReviewSelection(other,[other],session),null);
 assert.equal(calendarReviewSelection(first,[second],session),null);
});
