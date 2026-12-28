const test=require('node:test');
const assert=require('node:assert/strict');
const {liveHealth,dataProblem,tradingProblem,HEALTH_GRACE_MS}=require('./liveHealth');

const live={state:'connected',message:'Live'};
const stream={mode:'websocket',userStream:'User WebSocket connected',stale:false};

test('healthy data and account stream show nothing',()=>{
 const h=liveHealth(null,{connection:live,marketState:'open',trading:stream},1000);
 assert.equal(h.visible,false);assert.equal(h.since,null);
 assert.equal(liveHealth(null,{connection:{state:'connected',message:'Updating',delayed:true},marketState:'open',trading:stream}).visible,false);
});

test('market closed or paused data is not a problem',()=>{
 assert.equal(dataProblem({state:'connecting',message:'Waiting for data'},'closed'),null);
 assert.equal(dataProblem({state:'disconnected',message:'Paused'},'open'),null);
});

test('data problems are amber and named',()=>{
 assert.equal(dataProblem({state:'error',message:'Stale data'},'open'),'Market data stale');
 assert.equal(dataProblem({state:'connecting',message:'Reconnecting'},'open'),'Market data reconnecting');
 assert.equal(dataProblem({state:'connecting',message:'Loading'},'open'),'Waiting for market data');
 const h=liveHealth({since:0},{connection:{state:'error',message:'Stale data'},marketState:'open',trading:stream},HEALTH_GRACE_MS);
 assert.equal(h.visible,true);assert.equal(h.level,'warning');assert.equal(h.text,'Data delayed');assert.equal(h.detail,'Data: Market data stale');
});

test('account stream problems are red and win over data problems',()=>{
 assert.equal(tradingProblem({mode:'websocket',userStream:'User stream disconnected · retrying in 4s'}),'Account stream offline');
 assert.equal(tradingProblem({mode:'websocket',userStream:'Connecting User stream'}),'Account stream connecting');
 assert.equal(tradingProblem({...stream,stale:true}),'Refreshing account data');
 assert.equal(tradingProblem({mode:'rest',stale:false}),null);
 assert.equal(tradingProblem(null),null);
 const h=liveHealth({since:0},{connection:{state:'error',message:'Disconnected'},marketState:'open',trading:{mode:'websocket',userStream:'User stream unavailable · x'}},HEALTH_GRACE_MS);
 assert.equal(h.level,'error');assert.equal(h.text,'Trading offline');
 assert.equal(h.detail,'Trading: Account stream offline · Data: Market data disconnected');
});

test('a problem shows only after the grace period and resets once healthy',()=>{
 const bad={connection:{state:'connecting',message:'Reconnecting'},marketState:'open',trading:stream};
 let h=liveHealth(null,bad,10000);assert.equal(h.visible,false);assert.equal(h.since,10000);
 h=liveHealth(h,bad,10000+HEALTH_GRACE_MS-1);assert.equal(h.visible,false);
 h=liveHealth(h,bad,10000+HEALTH_GRACE_MS);assert.equal(h.visible,true);
 h=liveHealth(h,{connection:live,marketState:'open',trading:stream},20000);assert.equal(h.visible,false);assert.equal(h.since,null);
 h=liveHealth(h,bad,21000);assert.equal(h.since,21000);assert.equal(h.visible,false);
});
