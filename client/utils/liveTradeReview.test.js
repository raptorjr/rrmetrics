const {test}=require('node:test');const assert=require('node:assert/strict');
const {liveReviewDecisions,liveReviewWindow,readLiveReviewBars}=require('./liveTradeReview');
const start=Date.parse('2026-12-07T10:00:00Z')/1000;
const trade={id:'p',marketKey:'CON.F.US.MGC.Z6',entryTime:start+30,exitTime:start+120,fills:[
 {kind:'entry',time:start+30,direction:'long',quantity:1,price:4000,raw:{id:1,orderId:8}},
 {kind:'entry',time:start+35,direction:'long',quantity:1,price:4001,raw:{id:2,orderId:8}},
 {kind:'exit',time:start+120,direction:'short',quantity:2,price:4010,raw:{id:3,orderId:9}}
]};
test('submission is distinct, no fill from its future or same instant leaks; partial fills share original order',()=>{
 const evidence={positionKey:'p',contractId:trade.marketKey,observations:[{orderId:8,tradeIds:[1,2],observedAt:(start+10)*1000,drawings:[]}]};
 const steps=liveReviewDecisions(trade,evidence);
 assert.deepEqual(steps.map(s=>s.label),['Entry submission','Entry fill','Additional entry fill','Exit','Full trade']);
 assert.equal(liveReviewWindow(trade,steps[0]).history[0].executions.length,0);
 assert.equal(liveReviewWindow(trade,steps[1]).history[0].executions.length,1);
 assert.equal(liveReviewWindow(trade,steps[1]).end,start);
 assert.equal(liveReviewWindow(trade,steps[3]).end,start+120);
 assert.equal(liveReviewDecisions(trade,{...evidence,contractId:'other'})[0].id,'fill-0');
 assert.equal(liveReviewDecisions(trade,{...evidence,observations:[{...evidence.observations[0],observedAt:(start+31)*1000}]}).some(s=>s.submission),false);
});
test('archive request is exact, bounded, rejects wrong scope and forming/future candles',async()=>{
 const step=liveReviewDecisions(trade)[3],window=liveReviewWindow(trade,step);
 const bar={time:window.end-60,open:100,high:101,low:99,close:100,volume:3};
 const data={source:'local-native-archive',contractId:trade.marketKey,timeframe:'1m',start:window.start,end:window.end,nextAfter:null,bars:[bar]};
 const fetcher=async(url,options)=>{assert.equal(url,'/api/live/market-archive-range');assert.deepEqual(JSON.parse(options.body),{connectionId:'c',contractId:trade.marketKey,timeframe:'1m',start:window.start,end:window.end,limit:1440});return {ok:true,json:async()=>data};};
 assert.equal((await readLiveReviewBars(fetcher,'c',trade,window)).bars[0].time,bar.time*1000);
 for(const change of [{contractId:'other'},{bars:[{...bar,time:window.end}]},{bars:[bar,bar]},{nextAfter:bar.time}]){
  await assert.rejects(readLiveReviewBars(async()=>({ok:true,json:async()=>({...data,...change})}),'c',trade,window));
 }
});

test('strategy-only submission stages and partial fills retain exact order assessment without future evidence',()=>{
 const strategy={orderId:8,tradeIds:[1,2],observedAt:(start+10)*1000,strategy:{strategyId:'s',version:1,answers:[]},definition:{conditions:[]}};
 const evidence={positionKey:'p',contractId:trade.marketKey,observations:[],strategyObservations:[strategy]};
 const steps=liveReviewDecisions(trade,evidence);
 assert.equal(steps[0].id,'submission-0');assert.equal(steps[0].strategyObservation,strategy);assert.equal(steps[0].drawingSnapshot,undefined);
 assert.equal(steps[2].strategyObservation,strategy);assert.equal(steps[3].strategyObservation,undefined);
 const separate=liveReviewDecisions(trade,{...evidence,observations:[{orderId:8,tradeIds:[1,2],observedAt:(start+5)*1000,drawings:[]}]});
 assert.equal(separate[0].strategyObservation,undefined);assert.equal(separate[1].strategyObservation,strategy);
 assert.equal(liveReviewDecisions(trade,{...evidence,strategyObservations:[{...strategy,orderId:999}]}).some(s=>s.strategyObservation),false);
 assert.equal(liveReviewDecisions(trade,{...evidence,strategyObservations:[{...strategy,observedAt:(start+40)*1000}]}).some(s=>s.strategyObservation),false);
});

test('management and exit observations reveal exact existing prefix and no later execution',()=>{
 const base={id:'m',observedAt:(start+60)*1000,section:'management',condition:{label:'Manage'},answer:'yes',tradeIds:[1,2]};
 const exit={...base,id:'e',section:'exit',observedAt:(start+90)*1000,answer:'unknown'};
 const evidence={positionKey:'p',contractId:trade.marketKey,managementObservations:[base,exit,{...base,id:'stale',tradeIds:[1]},{...exit,id:'late',observedAt:trade.exitTime*1000},{...exit,id:'wrong',tradeIds:[2,1]}]};
 const steps=liveReviewDecisions(trade,evidence);
 const observations=steps.filter(s=>s.managementObservation);
 assert.deepEqual(observations.map(s=>s.label),['Management observation','Exit observation']);
 assert.equal(liveReviewWindow(trade,observations[0]).history[0].executions.length,2);
 assert.equal(liveReviewWindow(trade,observations[1]).end,start+60);
 assert.equal(liveReviewDecisions(trade,{...evidence,contractId:'wrong'}).some(s=>s.managementObservation),false);
});

test('later partial fill cannot rescue an observation made after the order first executed',()=>{
 const observation={orderId:8,tradeIds:[1,2],observedAt:(start+32)*1000,strategy:{strategyId:'s',version:1,answers:[]},definition:{conditions:[]}};
 const steps=liveReviewDecisions(trade,{positionKey:'p',contractId:trade.marketKey,strategyObservations:[observation],observations:[]});
 assert.equal(steps.some(s=>s.strategyObservation||s.submission),false);
});
